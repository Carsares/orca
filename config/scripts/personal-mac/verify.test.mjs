import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parse } from 'yaml'
import { createLocalBuildVersion } from '../desktop-distribution/macos/build-mac-local.mjs'

const isVitest = Boolean(process.env.VITEST)
const testRunner = isVitest ? await import('vitest') : await import('node:test')
const { describe, it } = testRunner
const beforeAll = isVitest ? testRunner.beforeAll : testRunner.before
const afterAll = isVitest ? testRunner.afterAll : testRunner.after

const require = createRequire(import.meta.url)
const repoRoot = resolve(import.meta.dirname, '../../..')
const verifier = join(import.meta.dirname, 'verify.cjs')
const {
  createMacBuildCompatibility
} = require('../desktop-distribution/macos/mac-build-compatibility.cjs')
const {
  serializeAssets
} = require('../desktop-distribution/runtime-verification/verify-packaged-mobile-web-bundle.cjs')

const rootPackageVersion = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).version
const commit = 'abcdef012345'
const version = createLocalBuildVersion(rootPackageVersion, 1, commit)
const personalPackage = { name: 'orca-personal', orcaPersonalMac: true, version, main: 'main.js' }
const personalFeed =
  'provider: github\nowner: Carsares\nrepo: orca\nupdaterCacheDirName: orca-personal-updater\n'
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

let root
let template

function write(path, content, mode) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  if (mode) {
    chmodSync(path, mode)
  }
}

async function writeAsar(resources, metadata) {
  const builderRequire = createRequire(require.resolve('electron-builder'))
  const asar = createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar')
  const source = mkdtempSync(join(root, 'asar-'))
  write(join(source, 'package.json'), JSON.stringify(metadata))
  write(join(source, 'main.js'), 'void 0')
  await asar.createPackage(source, join(resources, 'app.asar'))
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'orca-personal-mac-'))
  template = join(root, 'template', 'Orca.app')
  const contents = join(template, 'Contents')
  const resources = join(contents, 'Resources')
  const html = '<!doctype html>'
  const assets = [
    {
      path: 'index.html',
      sha256: sha256(html),
      byteLength: html.length,
      contentType: 'text/html'
    }
  ]
  const mobileWeb = join(resources, 'app.asar.unpacked/out/mobile-web')
  write(join(resources, 'app-update.yml'), personalFeed)
  write(
    join(resources, 'orca-local-build.json'),
    JSON.stringify(createMacBuildCompatibility({ version, commit, architecture: 'arm64' }))
  )
  write(join(resources, 'app.asar.unpacked/out/renderer/index.html'), html)
  write(join(mobileWeb, 'index.html'), html)
  write(
    join(mobileWeb, 'manifest.json'),
    JSON.stringify({
      schemaVersion: 1,
      buildId: sha256(serializeAssets(assets)),
      desktopVersion: version,
      minCompatibleRuntimeProtocolVersion: 1,
      runtimeProtocolVersion: 1,
      totalBytes: html.length,
      entrypoint: 'index.html',
      assets
    })
  )
  write(join(resources, 'relay/wsl/wsl-browser-network-relay.js'), 'void 0')
  write(join(resources, 'relay/wsl/.browser-network-version'), '1')
  write(join(contents, 'MacOS/orca-process-query'), 'bin', 0o755)
  write(join(contents, 'Helpers/Orca Agents.app/Contents/MacOS/orca-process-query'), 'bin', 0o755)
  await writeAsar(resources, personalPackage)
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

function verify(app, ...args) {
  // Chunk budgets need a real build; every other contract runs here.
  const result = spawnSync(process.execPath, [verifier, app, '--skip-main-chunks', ...args], {
    encoding: 'utf8'
  })
  return { status: result.status, output: result.stdout + result.stderr }
}

const tamperCases = [
  {
    label: 'the official update feed',
    tamper: (r) => write(join(r, 'app-update.yml'), personalFeed.replace('Carsares', 'stablyai')),
    message: 'owner must be Carsares'
  },
  {
    label: 'the official updater cache',
    tamper: (r) =>
      write(join(r, 'app-update.yml'), personalFeed.replace('orca-personal-', 'orca-')),
    message: 'Unexpected updaterCacheDirName'
  },
  {
    label: 'official package metadata',
    tamper: (r) => writeAsar(r, { ...personalPackage, name: 'orca' }),
    message: 'name must be orca-personal'
  },
  {
    label: 'a missing personal marker',
    tamper: (r) => writeAsar(r, { ...personalPackage, orcaPersonalMac: undefined }),
    message: 'must set orcaPersonalMac=true'
  },
  {
    label: 'a changed mobile web asset',
    tamper: (r) => write(join(r, 'app.asar.unpacked/out/mobile-web/index.html'), '<!doctype evil>'),
    message: 'index.html hashes to'
  },
  {
    label: 'a missing process-query helper',
    tamper: (r) => rmSync(join(r, '../MacOS/orca-process-query')),
    message: 'Missing Contents/MacOS/orca-process-query'
  },
  {
    label: 'a Bun AOT runtime without its SQLite library',
    tamper: (r) => write(join(r, 'runtime/bun-aot/orca-runtime'), 'bin', 0o755),
    message: 'Missing bundled Bun AOT SQLite library'
  }
]

describe('personal Mac package verification', () => {
  it('accepts an isolated personal package with the repo derived local version', () => {
    assert.match(version, /^[0-9]+\.[0-9]+\.[0-9]+-local\.[0-9]+\.[a-f0-9]+$/)
    const result = verify(template, '--expected-version', version, '--expected-commit', commit)
    assert.match(result.output, /\[personal-mac\/verify\] OK/)
    assert.equal(result.status, 0)
  })

  for (const { label, tamper, message } of tamperCases) {
    it(`rejects ${label}`, async () => {
      const app = join(mkdtempSync(join(root, 'case-')), 'Orca.app')
      cpSync(template, app, { recursive: true })
      await tamper(join(app, 'Contents/Resources'))
      const result = verify(app)
      assert.ok(result.output.includes(message), `expected "${message}" in:\n${result.output}`)
      assert.equal(result.status, 1)
    })
  }
})

it('packages only on manual dispatch from a personal branch of the fork', () => {
  const workflow = parse(
    readFileSync(join(repoRoot, '.github/workflows/adhoc-mac-build.yml'), 'utf8')
  )
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch'])
  assert.deepEqual(workflow.permissions, { contents: 'read' })
  assert.equal(
    workflow.jobs.package.if,
    "github.repository == 'Carsares/orca' && (github.ref == 'refs/heads/personal/enhanced' || startsWith(github.ref, 'refs/heads/personal/enhanced-'))"
  )
})
