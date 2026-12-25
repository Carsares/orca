import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isDirectInvocation } from '../../tool-invocation/script-entry-detection.mjs'
import { MACOS_DEPLOYMENT_TARGET } from '../posix/build-provider-exec.mjs'
import { isMacSingleArchBuild, resolveMacNativeBuildTriples } from './swift-cli-helper-macos.mjs'

const repoRoot = path.resolve(import.meta.dirname, '../../../..')
const packagePath = path.join(repoRoot, 'native', 'computer-use-macos')
const binaryPath = path.join(packagePath, '.build', 'release', 'orca-computer-use-macos')
const appPath = path.join(packagePath, '.build', 'release', 'Orca Computer Use.app')
const appExecutablePath = path.join(appPath, 'Contents', 'MacOS', 'orca-computer-use-macos')
const appIconPath = path.join(appPath, 'Contents', 'Resources', 'AppIcon.icns')
const entitlementsPath = path.join(
  repoRoot,
  'resources',
  'build',
  'entitlements.computer-use.mac.plist'
)
const bundleId = process.env.ORCA_COMPUTER_MACOS_BUNDLE_ID ?? 'com.stablyai.orca.computer-use'
const displayName = 'Orca Computer Use'

export function resolveComputerMacosBuildMode({
  argv = [],
  env = process.env,
  arch = process.arch
} = {}) {
  const singleArch = isMacSingleArchBuild({ argv, env })
  const triples = resolveMacNativeBuildTriples({ argv, env, arch })
  const directSwiftc =
    env.ORCA_PERSONAL_MAC === '1' ||
    env.ORCA_MAC_SINGLE_ARCH === '1' ||
    argv.includes('--direct-swiftc')
  return { singleArch, triples, directSwiftc }
}

export function assertZeroExternalPackageDependencies(manifest) {
  if (typeof manifest !== 'string' || !manifest.trim()) {
    throw new Error('Package.swift manifest must be a non-empty string.')
  }
  const stripped = stripSwiftComments(manifest)
  const packageArgs = parsePackageArguments(stripped)
  if (
    /\.package\s*\(/.test(stripped) ||
    /\.product\s*\(/.test(stripped) ||
    packageArgs.has('dependencies')
  ) {
    throw new Error(
      'Direct swiftc build requires Package.swift to have zero external package dependencies.'
    )
  }
  validatePackageTargets(packageArgs.get('targets'))
}

export function collectSwiftSourceFiles(dir) {
  const rootDir = path.resolve(dir)
  const files = []
  const stack = [rootDir]
  while (stack.length > 0) {
    const current = stack.pop()
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.isFile() && entry.name.endsWith('.swift')) {
        files.push(fullPath)
      }
    }
  }
  files.sort()
  if (files.length === 0) {
    throw new Error(`No .swift source files found in ${rootDir}`)
  }
  return files
}

function main() {
  if (process.platform !== 'darwin') {
    process.exit(0)
  }
  try {
    const mode = resolveComputerMacosBuildMode({
      argv: process.argv.slice(2),
      env: process.env,
      arch: process.arch
    })
    const manifest = assertPackageMatchesDeploymentTarget()
    if (mode.directSwiftc) {
      assertZeroExternalPackageDependencies(manifest)
      buildDirectWithSwiftc(mode.triples)
    } else {
      buildWithSwiftPackageManager(mode.triples)
    }
    chmodSync(binaryPath, 0o755)
    createHelperApp(resolveSigningIdentity())
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    if (error && typeof error === 'object' && typeof error.signal === 'string') {
      process.kill(process.pid, error.signal)
    }
    const status =
      error && typeof error === 'object' && typeof error.status === 'number' ? error.status : 1
    process.exit(status)
  }
}

// Why: the binary's minos comes from Package.swift and the plist floor from
// MACOS_DEPLOYMENT_TARGET; if they drift, Launch Services rejects the helper (#20418).
function assertPackageMatchesDeploymentTarget() {
  const manifest = readFileSync(path.join(packagePath, 'Package.swift'), 'utf8')
  const packageTarget = manifest.match(/\.macOS\("([^"]+)"\)/)?.[1]
  if (packageTarget !== MACOS_DEPLOYMENT_TARGET) {
    throw new Error(
      `Package.swift platform .macOS(${packageTarget ?? '<unparsed>'}) must equal MACOS_DEPLOYMENT_TARGET (${MACOS_DEPLOYMENT_TARGET}).`
    )
  }
  return manifest
}

function buildWithSwiftPackageManager(triples) {
  const builtBinaries = triples.map((triple) => {
    // SwiftPM 6.4+ swiftbuild default skips the .build/<triple>/release layout lipo reads (#21145)
    run('swift', [
      'build',
      '-c',
      'release',
      '--package-path',
      packagePath,
      '--triple',
      triple,
      '--build-system',
      'native'
    ])
    return path.join(packagePath, '.build', triple, 'release', 'orca-computer-use-macos')
  })
  finalizeBuiltBinary(builtBinaries)
}

function buildDirectWithSwiftc(triples) {
  const coreSwiftFiles = collectSwiftSourceFiles(
    path.join(packagePath, 'Sources', 'OrcaComputerUseMacOSCore')
  )
  const appSwiftFiles = collectSwiftSourceFiles(
    path.join(packagePath, 'Sources', 'OrcaComputerUseMacOS')
  )
  const workDir = mkdtempSync(path.join(tmpdir(), 'orca-computer-use-macos-'))
  try {
    const builtBinaries = triples.map((triple) => {
      const tripleDir = path.join(workDir, triple)
      mkdirSync(tripleDir, { recursive: true })
      const coreModulePath = path.join(tripleDir, 'OrcaComputerUseMacOSCore.swiftmodule')
      const coreObjectPath = path.join(tripleDir, 'OrcaComputerUseMacOSCore.o')
      const output = path.join(workDir, `orca-computer-use-macos-${triple}`)
      run('swiftc', [
        '-O',
        '-wmo',
        '-swift-version',
        '6',
        '-target',
        `${triple}${MACOS_DEPLOYMENT_TARGET}`,
        '-module-name',
        'OrcaComputerUseMacOSCore',
        '-emit-module',
        '-emit-module-path',
        coreModulePath,
        '-emit-object',
        '-parse-as-library',
        ...coreSwiftFiles,
        '-o',
        coreObjectPath
      ])
      run('swiftc', [
        '-O',
        '-wmo',
        '-swift-version',
        '6',
        '-target',
        `${triple}${MACOS_DEPLOYMENT_TARGET}`,
        '-module-name',
        'OrcaComputerUseMacOS',
        '-I',
        tripleDir,
        ...appSwiftFiles,
        coreObjectPath,
        '-o',
        output
      ])
      return output
    })
    finalizeBuiltBinary(builtBinaries)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

function finalizeBuiltBinary(builtBinaries) {
  // Replace SwiftPM's .build/release symlink with a real directory so CI caches archive the outputs.
  rmSync(path.dirname(binaryPath), { recursive: true, force: true })
  mkdirSync(path.dirname(binaryPath), { recursive: true })
  if (builtBinaries.length === 1) {
    copyFileSync(builtBinaries[0], binaryPath)
  } else {
    run('lipo', ['-create', ...builtBinaries, '-output', binaryPath])
  }
  run('strip', ['-x', binaryPath])
}

function createHelperApp(signingIdentity) {
  rmSync(appPath, { recursive: true, force: true })
  mkdirSync(path.dirname(appExecutablePath), { recursive: true })
  mkdirSync(path.join(appPath, 'Contents', 'Resources'), { recursive: true })
  copyFileSync(binaryPath, appExecutablePath)
  copyFileSync(path.join(repoRoot, 'resources', 'build', 'icon.icns'), appIconPath)
  chmodSync(appExecutablePath, 0o755)
  writeFileSync(path.join(appPath, 'Contents', 'Info.plist'), infoPlist(), 'utf8')
  run('codesign', codesignArgs(signingIdentity, appPath))
}

function stripSwiftComments(source) {
  let out = ''
  let inString = false
  let blockDepth = 0
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]
    if (blockDepth > 0) {
      if (ch === '/' && next === '*') {
        blockDepth += 1
        i += 1
      } else if (ch === '*' && next === '/') {
        blockDepth -= 1
        i += 1
        out += ' '
      } else if (ch === '\n') {
        out += '\n'
      }
      continue
    }
    if (inString) {
      out += ch
      if (ch === '\\' && next !== undefined) {
        out += next
        i += 1
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        i += 1
      }
      if (i < source.length) {
        out += '\n'
      }
      continue
    }
    if (ch === '/' && next === '*') {
      blockDepth = 1
      i += 1
      continue
    }
    if (ch === '"') {
      inString = true
    }
    out += ch
  }
  return out
}

const FORBIDDEN_TARGET_SETTINGS = [
  'resources',
  'swiftSettings',
  'cSettings',
  'cxxSettings',
  'linkerSettings',
  'plugins'
]

function parsePackageArguments(stripped) {
  const matches = [...stripped.matchAll(/\bPackage\s*\(/g)]
  if (matches.length !== 1) {
    throw new Error('Package.swift must declare a single SwiftPM Package.')
  }
  const openIndex = matches[0].index + matches[0][0].length - 1
  const closeIndex = findMatchingDelimiter(stripped, openIndex, '(', ')')
  if (closeIndex === -1) {
    throw new Error('Unbalanced Package(...) declaration in Package.swift.')
  }
  return parseSwiftLabeledArgs(stripped.slice(openIndex + 1, closeIndex), 'Package')
}

function validatePackageTargets(targetsExpr) {
  if (
    typeof targetsExpr !== 'string' ||
    !targetsExpr.startsWith('[') ||
    findMatchingDelimiter(targetsExpr, 0, '[', ']') !== targetsExpr.length - 1
  ) {
    throw new Error('Package.swift must declare a literal targets: [...] array.')
  }
  const entries = splitTopLevelCommaSeparated(targetsExpr.slice(1, -1))
  let coreCount = 0
  let appCount = 0
  for (const entry of entries) {
    const { kind, body } = parseTargetCall(entry)
    if (kind === 'testTarget') {
      continue
    }
    const args = parseSwiftLabeledArgs(body, `.${kind}`)
    const name = parseSwiftStringLiteral(args.get('name'))
    if (kind === 'target' && name === 'OrcaComputerUseMacOSCore') {
      coreCount += 1
      validateCoreTarget(args)
    } else if (kind === 'executableTarget' && name === 'OrcaComputerUseMacOS') {
      appCount += 1
      validateAppTarget(args)
    } else {
      throw new Error(
        `Direct swiftc build only supports non-test targets .target("OrcaComputerUseMacOSCore") and .executableTarget("OrcaComputerUseMacOS"); unexpected .${kind}(${name ? JSON.stringify(name) : '<unparsed>'}) in Package.swift.`
      )
    }
  }
  if (coreCount !== 1) {
    throw new Error('Package.swift must declare exactly one OrcaComputerUseMacOSCore target.')
  }
  if (appCount !== 1) {
    throw new Error(
      'Package.swift must declare exactly one OrcaComputerUseMacOS executable target.'
    )
  }
}

function parseTargetCall(entry) {
  const match = /^\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(entry)
  if (!match) {
    throw new Error(`Unsupported target declaration in Package.swift: ${entry}`)
  }
  const openIndex = match[0].length - 1
  const closeIndex = findMatchingDelimiter(entry, openIndex, '(', ')')
  if (closeIndex !== entry.length - 1) {
    throw new Error(`Unsupported target declaration in Package.swift: ${entry}`)
  }
  return { kind: match[1], body: entry.slice(openIndex + 1, closeIndex) }
}

function assertNoForbiddenOrUnknownTargetArgs(args, targetName, allowedKeys) {
  for (const setting of FORBIDDEN_TARGET_SETTINGS) {
    if (args.has(setting)) {
      throw new Error(
        `Direct swiftc build does not support ${setting}: on ${targetName} in Package.swift.`
      )
    }
  }
  for (const key of args.keys()) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Unsupported ${key}: setting on ${targetName} in Package.swift.`)
    }
  }
}

function validateCoreTarget(args) {
  if (args.has('dependencies')) {
    throw new Error('OrcaComputerUseMacOSCore must not declare dependencies in Package.swift.')
  }
  assertNoForbiddenOrUnknownTargetArgs(args, 'OrcaComputerUseMacOSCore', new Set(['name', 'path']))
  if (parseSwiftStringLiteral(args.get('path')) !== 'Sources/OrcaComputerUseMacOSCore') {
    throw new Error(
      'OrcaComputerUseMacOSCore path must be "Sources/OrcaComputerUseMacOSCore" in Package.swift.'
    )
  }
}

function validateAppTarget(args) {
  assertNoForbiddenOrUnknownTargetArgs(
    args,
    'OrcaComputerUseMacOS',
    new Set(['name', 'dependencies', 'path'])
  )
  const deps = parseSwiftStringArrayLiteral(args.get('dependencies'))
  if (!deps || deps.length !== 1 || deps[0] !== 'OrcaComputerUseMacOSCore') {
    throw new Error(
      'OrcaComputerUseMacOS dependencies must be ["OrcaComputerUseMacOSCore"] in Package.swift.'
    )
  }
  if (parseSwiftStringLiteral(args.get('path')) !== 'Sources/OrcaComputerUseMacOS') {
    throw new Error(
      'OrcaComputerUseMacOS path must be "Sources/OrcaComputerUseMacOS" in Package.swift.'
    )
  }
}

const MATCHING_CLOSERS = { '(': ')', '[': ']', '{': '}' }

function findMatchingDelimiter(source, openIndex, openChar, closeChar) {
  if (source[openIndex] !== openChar) {
    return -1
  }
  const stack = [closeChar]
  let inString = false
  for (let i = openIndex + 1; i < source.length; i += 1) {
    const ch = source[i]
    if (inString) {
      if (ch === '\\' && i + 1 < source.length) {
        i += 1
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (MATCHING_CLOSERS[ch]) {
      stack.push(MATCHING_CLOSERS[ch])
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) {
        return -1
      }
      if (stack.length === 0) {
        return i
      }
    }
  }
  return -1
}

function splitTopLevelCommaSeparated(source) {
  const trimmed = source.trim()
  if (!trimmed) {
    return []
  }
  const items = []
  const stack = []
  let inString = false
  let start = 0
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]
    if (inString) {
      if (ch === '\\' && i + 1 < trimmed.length) {
        i += 1
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (MATCHING_CLOSERS[ch]) {
      stack.push(MATCHING_CLOSERS[ch])
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) {
        throw new Error('Unbalanced delimiters in Package.swift.')
      }
    } else if (ch === ',' && stack.length === 0) {
      const part = trimmed.slice(start, i).trim()
      if (!part) {
        throw new Error('Malformed comma-separated list in Package.swift.')
      }
      items.push(part)
      start = i + 1
    }
  }
  if (inString || stack.length > 0) {
    throw new Error('Unbalanced syntax in Package.swift.')
  }
  const tail = trimmed.slice(start).trim()
  if (tail) {
    items.push(tail)
  }
  return items
}

function parseSwiftLabeledArgs(body, context) {
  const args = new Map()
  for (const item of splitTopLevelCommaSeparated(body)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([\s\S]+)$/.exec(item)
    if (!match) {
      throw new Error(`Unparseable argument in ${context} of Package.swift: ${item}`)
    }
    const [, label, value] = match
    if (args.has(label)) {
      throw new Error(`Duplicate ${label}: argument in ${context} of Package.swift.`)
    }
    args.set(label, value.trim())
  }
  return args
}

function parseSwiftStringLiteral(expr) {
  if (typeof expr !== 'string') {
    return null
  }
  const match = /^"([^"\\]*)"$/.exec(expr.trim())
  return match ? match[1] : null
}

function parseSwiftStringArrayLiteral(expr) {
  if (
    typeof expr !== 'string' ||
    !expr.startsWith('[') ||
    findMatchingDelimiter(expr, 0, '[', ']') !== expr.length - 1
  ) {
    return null
  }
  const items = splitTopLevelCommaSeparated(expr.slice(1, -1))
  const strings = []
  for (const item of items) {
    const parsed = parseSwiftStringLiteral(item)
    if (parsed === null) {
      return null
    }
    strings.push(parsed)
  }
  return strings
}

function codesignArgs(identity, targetPath) {
  const args = ['--force', '--deep', '--sign', identity]
  if (process.env.ORCA_MAC_RELEASE === '1' && identity !== '-') {
    args.push('--options', 'runtime', '--timestamp', '--entitlements', entitlementsPath)
  }
  args.push(targetPath)
  return args
}

function resolveSigningIdentity() {
  if (process.env.ORCA_PERSONAL_MAC === '1') {
    return '-'
  }
  const explicitIdentity = process.env.ORCA_COMPUTER_MACOS_SIGN_IDENTITY ?? process.env.CSC_NAME
  if (explicitIdentity) {
    return explicitIdentity
  }
  const identities = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8'
  })
  if (identities.status !== 0 || !identities.stdout) {
    return '-'
  }
  const developmentMatch = identities.stdout.match(/"([^"]*Apple Development:[^"]+)"/)
  if (process.env.ORCA_MAC_RELEASE !== '1' && developmentMatch) {
    return developmentMatch[1]
  }
  const releaseMatch =
    identities.stdout.match(/"([^"]*Developer ID Application:[^"]+)"/) ??
    identities.stdout.match(/"([^"]*Apple Distribution:[^"]+)"/)
  return releaseMatch?.[1] ?? developmentMatch?.[1] ?? '-'
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) {
    const error = new Error(`Failed to run ${command}: ${result.error.message}`, {
      cause: result.error
    })
    error.status = result.status ?? 1
    error.signal = result.signal ?? null
    throw error
  }
  if (result.signal) {
    const error = new Error(`${command} terminated with signal ${result.signal}`)
    error.status = null
    error.signal = result.signal
    throw error
  }
  if (result.status !== 0) {
    const error = new Error(`${command} exited with status ${result.status ?? 1}`)
    error.status = result.status ?? 1
    error.signal = null
    throw error
  }
}

function infoPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleExecutable</key>
  <string>orca-computer-use-macos</string>
  <key>CFBundleIdentifier</key>
  <string>${escapePlist(bundleId)}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleName</key>
  <string>${escapePlist(displayName)}</string>
  <key>CFBundleDisplayName</key>
  <string>${escapePlist(displayName)}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>${MACOS_DEPLOYMENT_TARGET}</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSAccessibilityUsageDescription</key>
  <string>Orca Computer Use needs Accessibility permission to read and interact with app interfaces when you ask Orca to use apps.</string>
  <key>NSScreenCaptureUsageDescription</key>
  <string>Orca Computer Use needs Screen Recording permission to capture app windows when you ask Orca to inspect your screen.</string>
</dict>
</plist>
`
}

function escapePlist(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

if (isDirectInvocation(import.meta.url, process.argv[1])) {
  main()
}
