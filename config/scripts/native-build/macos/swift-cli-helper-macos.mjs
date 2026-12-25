import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '../../../..')

export function isMacSingleArchBuild({ argv = [], env = process.env, singleArch } = {}) {
  if (typeof singleArch === 'boolean') {
    return singleArch
  }
  return (
    argv.includes('--single-arch') ||
    env.ORCA_PERSONAL_MAC === '1' ||
    env.ORCA_MAC_SINGLE_ARCH === '1'
  )
}

export function resolveMacNativeBuildTriples({
  argv = [],
  env = process.env,
  arch = process.arch,
  singleArch
} = {}) {
  return isMacSingleArchBuild({ argv, env, singleArch })
    ? [arch === 'arm64' ? 'arm64-apple-macosx' : 'x86_64-apple-macosx']
    : ['arm64-apple-macosx', 'x86_64-apple-macosx']
}

/** Builds a single-file Swift CLI helper from native/<nativeDir>/main.swift (universal unless single-arch opt-in). */
export function buildSwiftCliHelper({
  nativeDir,
  executable,
  argv = [],
  minimumMacOSVersion = '11.0',
  singleArch
}) {
  if (process.platform !== 'darwin') {
    return
  }
  const sourcePath = path.join(repoRoot, 'native', nativeDir, 'main.swift')
  const outputPath =
    readArg(argv, '--output') ??
    path.join(repoRoot, 'native', nativeDir, '.build', 'release', executable)
  const resolvedSingleArch =
    singleArch === undefined ? isMacSingleArchBuild({ argv, env: process.env }) : singleArch
  const triples = resolveMacNativeBuildTriples({
    argv,
    env: process.env,
    arch: process.arch,
    singleArch: resolvedSingleArch
  })
  const workDir = mkdtempSync(path.join(tmpdir(), `${executable}-`))
  try {
    const builtBinaries = triples.map((triple) => {
      const output = path.join(workDir, `${executable}-${triple}`)
      execFileSync(
        'swiftc',
        ['-O', sourcePath, '-target', `${triple}${minimumMacOSVersion}`, '-o', output],
        { stdio: 'inherit' }
      )
      return output
    })
    mkdirSync(path.dirname(outputPath), { recursive: true })
    if (builtBinaries.length === 1) {
      execFileSync('cp', [builtBinaries[0], outputPath])
    } else {
      execFileSync('lipo', ['-create', ...builtBinaries, '-output', outputPath])
    }
    chmodSync(outputPath, 0o755)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

const DEV_SWIFT_CLI_HELPERS = [
  [
    'keyboard-layout-macos',
    'orca-keyboard-layout',
    'shifted Option composition stays conservative'
  ],
  ['process-footprint-macos', 'orca-process-footprint', 'memory panel falls back to top'],
  ['socket-owner-macos', 'orca-socket-owner', 'paired port forwards refuse to start']
]

/** Dev bundles build each helper for the host arch; a missing swiftc only degrades that helper's feature. */
export function buildDevSwiftCliHelpers(macOsDir) {
  for (const [nativeDir, executable, fallback] of DEV_SWIFT_CLI_HELPERS) {
    try {
      buildSwiftCliHelper({
        nativeDir,
        executable,
        singleArch: true,
        argv: ['--output', path.join(macOsDir, executable)]
      })
    } catch (error) {
      console.warn(
        `[orca-dev] ${executable} helper build failed (${fallback}): ${error?.message ?? error}`
      )
    }
  }
}

function readArg(argv, name) {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}
