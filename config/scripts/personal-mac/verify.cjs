'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const path = require('node:path')
const { parse: parseYaml } = require('yaml')

const REPO_ROOT = path.resolve(__dirname, '../../..')
const { WSL_BROWSER_NETWORK_RELAY_BUNDLE_NAME, WSL_BROWSER_NETWORK_RELAY_VERSION_FILE } = require(
  path.join(REPO_ROOT, 'src/shared/browser/network/tunnels/wsl-browser-network-relay-contract.ts')
)
const { bunAotSqliteLibraryPath } = require(
  path.join(REPO_ROOT, 'config/bundled-bun-aot-runtime.cjs')
)
const { createMacBuildCompatibility } = require(
  path.join(REPO_ROOT, 'config/scripts/desktop-distribution/macos/mac-build-compatibility.cjs')
)
const { assertMobileWebBundleBuilt } = require(
  path.join(
    REPO_ROOT,
    'config/scripts/desktop-distribution/runtime-verification/verify-packaged-mobile-web-bundle.cjs'
  )
)
const { verifyPackagedMainChunks } = require(
  path.join(
    REPO_ROOT,
    'config/scripts/desktop-distribution/runtime-verification/verify-packaged-main-chunks.cjs'
  )
)

function usage() {
  return [
    'Usage: node config/scripts/personal-mac/verify.cjs <Orca.app|Contents/Resources> [options]',
    '  --expected-version <version>',
    '  --expected-commit <sha>',
    '  --expected-owner <github-owner>',
    '  --expected-asar-hash <sha256-hex>',
    '  --require-bun-aot',
    '  --skip-main-chunks'
  ].join('\n')
}

function parseArgs(argv) {
  const opts = {
    target: null,
    expectedVersion: null,
    expectedCommit: null,
    expectedOwner: null,
    expectedAsarHash: null,
    requireBunAot: false,
    skipMainChunks: false
  }
  const valueFlags = {
    '--expected-version': 'expectedVersion',
    '--expected-commit': 'expectedCommit',
    '--expected-owner': 'expectedOwner',
    '--expected-asar-hash': 'expectedAsarHash'
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      console.log(usage())
      process.exit(0)
    }
    if (arg === '--require-bun-aot') {
      opts.requireBunAot = true
      continue
    }
    if (arg === '--skip-main-chunks') {
      opts.skipMainChunks = true
      continue
    }
    if (Object.hasOwn(valueFlags, arg)) {
      const value = argv[++i]
      if (!value || value.startsWith('--')) {
        throw Object.assign(new Error(`Missing value for ${arg}`), { exitCode: 2 })
      }
      opts[valueFlags[arg]] = value
      continue
    }
    if (arg.startsWith('--')) {
      throw Object.assign(new Error(`Unknown option: ${arg}`), { exitCode: 2 })
    }
    if (opts.target !== null) {
      throw Object.assign(new Error(`Unexpected extra positional argument: ${arg}`), {
        exitCode: 2
      })
    }
    opts.target = arg
  }
  if (!opts.target) {
    throw Object.assign(new Error('Missing target path to Orca.app or Contents/Resources'), {
      exitCode: 2
    })
  }
  if (opts.expectedAsarHash && !/^[0-9a-fA-F]{64}$/.test(opts.expectedAsarHash)) {
    throw Object.assign(new Error('--expected-asar-hash must be 64 hex characters'), {
      exitCode: 2
    })
  }
  return opts
}

function loadAsar() {
  const builderRequire = createRequire(require.resolve('electron-builder', { paths: [REPO_ROOT] }))
  return createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar')
}

function readExpectedOwner() {
  const cfg = fs.readFileSync(path.join(REPO_ROOT, 'config/electron-builder.config.cjs'), 'utf8')
  const match = cfg.match(/feed\.owner !== '([a-zA-Z0-9-]+)'/)
  assert.ok(match, 'Unable to read expected personal feed owner from electron-builder.config.cjs')
  return match[1]
}

function assertNonEmptyRegularFile(filePath, label, { executable = false } = {}) {
  let stat
  try {
    stat = fs.lstatSync(filePath)
  } catch {
    throw new Error(`Missing ${label}: ${filePath}`)
  }
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), `${label} must be a regular file: ${filePath}`)
  assert.ok(stat.size > 0, `${label} must be non-empty: ${filePath}`)
  if (executable) {
    assert.ok((stat.mode & 0o111) !== 0, `${label} must be executable: ${filePath}`)
  }
}

function resolveBundlePaths(targetArg) {
  const resolved = path.resolve(targetArg)
  assert.ok(fs.existsSync(resolved), `Target path does not exist: ${resolved}`)
  const contentsResources = path.join(resolved, 'Contents', 'Resources')
  if (fs.existsSync(contentsResources) && fs.statSync(contentsResources).isDirectory()) {
    return {
      appDir: resolved,
      contentsDir: path.join(resolved, 'Contents'),
      resourcesDir: contentsResources
    }
  }
  const resourcesDir = resolved
  const parent = path.dirname(resourcesDir)
  const contentsDir =
    path.basename(resourcesDir) === 'Resources' && path.basename(parent) === 'Contents'
      ? parent
      : null
  const appDir = contentsDir ? path.dirname(contentsDir) : null
  return { appDir, contentsDir, resourcesDir }
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function verifyPackage(opts) {
  const { contentsDir, resourcesDir } = resolveBundlePaths(opts.target)
  const expectedOwner = opts.expectedOwner ?? readExpectedOwner()

  const updatePath = path.join(resourcesDir, 'app-update.yml')
  assertNonEmptyRegularFile(updatePath, 'app-update.yml')
  const update = parseYaml(fs.readFileSync(updatePath, 'utf8'))
  assert.equal(update.provider, 'github', 'app-update.yml provider must be github')
  assert.equal(update.host ?? 'github.com', 'github.com', 'app-update.yml host must be github.com')
  assert.equal(update.owner, expectedOwner, `app-update.yml owner must be ${expectedOwner}`)
  assert.equal(update.repo, 'orca', 'app-update.yml repo must be orca')
  const cache = update.updaterCacheDirName
  assert.ok(typeof cache === 'string' && cache.trim(), 'Missing updaterCacheDirName')
  assert.equal(cache.trim(), 'orca-personal-updater', 'Unexpected updaterCacheDirName')

  const metaPath = path.join(resourcesDir, 'orca-local-build.json')
  assertNonEmptyRegularFile(metaPath, 'orca-local-build.json')
  const metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  assert.equal(metadata.platform, 'darwin', 'orca-local-build.json platform must be darwin')
  assert.equal(metadata.architecture, 'arm64', 'orca-local-build.json architecture must be arm64')
  assert.deepEqual(
    metadata,
    createMacBuildCompatibility(metadata),
    'orca-local-build.json does not match createMacBuildCompatibility contract'
  )
  if (opts.expectedVersion) {
    assert.equal(metadata.version, opts.expectedVersion, 'orca-local-build.json version mismatch')
  }
  if (opts.expectedCommit) {
    assert.equal(
      metadata.commit,
      opts.expectedCommit.slice(0, 12),
      'orca-local-build.json commit mismatch'
    )
  }

  const archivePath = path.join(resourcesDir, 'app.asar')
  assertNonEmptyRegularFile(archivePath, 'app.asar')
  const asar = loadAsar()
  const actualHeaderHash = sha256Hex(asar.getRawHeader(archivePath).headerString)
  if (opts.expectedAsarHash) {
    assert.equal(
      actualHeaderHash,
      opts.expectedAsarHash.toLowerCase(),
      'app.asar header SHA-256 mismatch'
    )
  }
  const pkg = JSON.parse(asar.extractFile(archivePath, 'package.json').toString('utf8'))
  assert.equal(pkg.name, 'orca-personal', 'app.asar package.json name must be orca-personal')
  assert.equal(pkg.orcaPersonalMac, true, 'app.asar package.json must set orcaPersonalMac=true')
  assert.equal(pkg.version, metadata.version, 'app.asar package.json version mismatch')
  assert.ok(
    typeof pkg.main === 'string' && pkg.main.length > 0,
    'app.asar package.json missing main'
  )
  assert.ok(
    asar.extractFile(archivePath, pkg.main.replace(/^\.\//, '')).length > 0,
    'app.asar main entry is empty'
  )

  assertNonEmptyRegularFile(
    path.join(resourcesDir, 'app.asar.unpacked', 'out', 'renderer', 'index.html'),
    'unpacked renderer index.html'
  )
  assertMobileWebBundleBuilt(path.join(resourcesDir, 'app.asar.unpacked', 'out', 'mobile-web'))

  // v1.4.321 browserRelayResource ships only the browser network relay bundle + version file under relay/wsl/.
  const relayWslDir = path.join(resourcesDir, 'relay', 'wsl')
  assertNonEmptyRegularFile(
    path.join(relayWslDir, WSL_BROWSER_NETWORK_RELAY_BUNDLE_NAME),
    'browser network relay bundle'
  )
  assertNonEmptyRegularFile(
    path.join(relayWslDir, WSL_BROWSER_NETWORK_RELAY_VERSION_FILE),
    'browser network relay version file'
  )
  assert.ok(
    !fs.existsSync(path.join(relayWslDir, 'wsl-agent-hook-relay.js')),
    'Unexpected Windows-only wsl-agent-hook-relay.js in macOS relay/wsl resource'
  )

  // v1.4.321 macOS process-query helper must be present in both the main bundle and Orca Agents.app.
  if (contentsDir) {
    assertNonEmptyRegularFile(
      path.join(contentsDir, 'MacOS', 'orca-process-query'),
      'Contents/MacOS/orca-process-query',
      { executable: true }
    )
    assertNonEmptyRegularFile(
      path.join(
        contentsDir,
        'Helpers',
        'Orca Agents.app',
        'Contents',
        'MacOS',
        'orca-process-query'
      ),
      'Orca Agents.app orca-process-query',
      { executable: true }
    )
  }

  // v1.4.321 Bun AOT runtime (optional unless --require-bun-aot) must always pair with its bundled SQLite dylib.
  const bunAotBin = path.join(resourcesDir, 'runtime', 'bun-aot', 'orca-runtime')
  const bunAotSqlite = bunAotSqliteLibraryPath(bunAotBin)
  const hasBunAotBin = fs.existsSync(bunAotBin)
  const hasBunAotSqlite = fs.existsSync(bunAotSqlite)
  if (opts.requireBunAot || hasBunAotBin || hasBunAotSqlite) {
    assertNonEmptyRegularFile(bunAotBin, 'bundled Bun AOT runtime', { executable: true })
    assertNonEmptyRegularFile(bunAotSqlite, 'bundled Bun AOT SQLite library', { executable: true })
  }

  if (!opts.skipMainChunks) {
    verifyPackagedMainChunks(resourcesDir)
  }

  console.log(
    `[personal-mac/verify] OK — version=${metadata.version} commit=${metadata.commit} owner=${expectedOwner} ` +
      `asarHeader=${actualHeaderHash.slice(0, 12)} bunAot=${hasBunAotBin ? 'bundled+sqlite' : 'none'}`
  )
}

if (require.main === module) {
  try {
    const opts = parseArgs(process.argv.slice(2))
    verifyPackage(opts)
  } catch (error) {
    const code = error && typeof error.exitCode === 'number' ? error.exitCode : 1
    console.error(
      `[personal-mac/verify] FAILED: ${error instanceof Error ? error.message : String(error)}`
    )
    if (code === 2) {
      console.error(usage())
    }
    process.exit(code)
  }
}

module.exports = { parseArgs, verifyPackage }
