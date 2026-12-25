import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  assertZeroExternalPackageDependencies,
  collectSwiftSourceFiles,
  resolveComputerMacosBuildMode
} from './build-computer-macos.mjs'
import { isMacSingleArchBuild, resolveMacNativeBuildTriples } from './swift-cli-helper-macos.mjs'

const isVitest = Boolean(process.env.VITEST)
const testRunner = isVitest ? await import('vitest') : await import('node:test')
const { describe, it } = testRunner

const repoRoot = path.resolve(import.meta.dirname, '../../../..')
const computerUseRoot = path.join(repoRoot, 'native', 'computer-use-macos')
const realManifest = readFileSync(path.join(computerUseRoot, 'Package.swift'), 'utf8')

describe('macOS single-arch and direct swiftc native build helpers', () => {
  it('defaults to upstream universal triples and SwiftPM mode when no opt-in is set', () => {
    assert.equal(isMacSingleArchBuild({ argv: [], env: {} }), false)
    assert.deepEqual(resolveMacNativeBuildTriples({ argv: [], env: {}, arch: 'arm64' }), [
      'arm64-apple-macosx',
      'x86_64-apple-macosx'
    ])
    assert.deepEqual(resolveComputerMacosBuildMode({ argv: [], env: {}, arch: 'arm64' }), {
      singleArch: false,
      triples: ['arm64-apple-macosx', 'x86_64-apple-macosx'],
      directSwiftc: false
    })
  })

  it('enables single-arch arm64 and direct swiftc when ORCA_PERSONAL_MAC=1', () => {
    const env = { ORCA_PERSONAL_MAC: '1' }
    assert.equal(isMacSingleArchBuild({ argv: [], env }), true)
    assert.deepEqual(resolveMacNativeBuildTriples({ argv: [], env, arch: 'arm64' }), [
      'arm64-apple-macosx'
    ])
    assert.deepEqual(resolveComputerMacosBuildMode({ argv: [], env, arch: 'arm64' }), {
      singleArch: true,
      triples: ['arm64-apple-macosx'],
      directSwiftc: true
    })
  })

  it('supports ORCA_MAC_SINGLE_ARCH=1 and --single-arch on both arm64 and x64', () => {
    const envSingle = { ORCA_MAC_SINGLE_ARCH: '1' }
    assert.deepEqual(resolveMacNativeBuildTriples({ argv: [], env: envSingle, arch: 'arm64' }), [
      'arm64-apple-macosx'
    ])
    assert.deepEqual(resolveMacNativeBuildTriples({ argv: [], env: envSingle, arch: 'x64' }), [
      'x86_64-apple-macosx'
    ])
    assert.deepEqual(resolveComputerMacosBuildMode({ argv: [], env: envSingle, arch: 'x64' }), {
      singleArch: true,
      triples: ['x86_64-apple-macosx'],
      directSwiftc: true
    })

    assert.deepEqual(
      resolveMacNativeBuildTriples({ argv: ['--single-arch'], env: {}, arch: 'arm64' }),
      ['arm64-apple-macosx']
    )
    assert.deepEqual(
      resolveMacNativeBuildTriples({ argv: ['--single-arch'], env: {}, arch: 'x64' }),
      ['x86_64-apple-macosx']
    )
    assert.deepEqual(
      resolveComputerMacosBuildMode({ argv: ['--single-arch'], env: {}, arch: 'arm64' }),
      {
        singleArch: true,
        triples: ['arm64-apple-macosx'],
        directSwiftc: false
      }
    )
    assert.deepEqual(
      resolveComputerMacosBuildMode({ argv: ['--direct-swiftc'], env: {}, arch: 'arm64' }),
      {
        singleArch: false,
        triples: ['arm64-apple-macosx', 'x86_64-apple-macosx'],
        directSwiftc: true
      }
    )
  })

  it('allows explicit singleArch boolean to override env and argv flags', () => {
    const personalEnv = { ORCA_PERSONAL_MAC: '1', ORCA_MAC_SINGLE_ARCH: '1' }
    assert.equal(
      isMacSingleArchBuild({ argv: ['--single-arch'], env: personalEnv, singleArch: false }),
      false
    )
    assert.deepEqual(
      resolveMacNativeBuildTriples({
        argv: ['--single-arch'],
        env: personalEnv,
        arch: 'arm64',
        singleArch: false
      }),
      ['arm64-apple-macosx', 'x86_64-apple-macosx']
    )
    assert.equal(isMacSingleArchBuild({ argv: [], env: {}, singleArch: true }), true)
    assert.deepEqual(
      resolveMacNativeBuildTriples({ argv: [], env: {}, arch: 'arm64', singleArch: true }),
      ['arm64-apple-macosx']
    )
  })

  it('accepts the real computer-use Package.swift and rejects external dependencies or missing targets', () => {
    assert.doesNotThrow(() => assertZeroExternalPackageDependencies(realManifest))

    const withExternalPackage = realManifest.replace(
      '\n    targets: [',
      '\n    dependencies: [.package(url: "https://example.com/pkg.git", from: "1.0.0")],\n    targets: ['
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withExternalPackage),
      /zero external package dependencies/i
    )

    const withTopLevelDependencies = realManifest.replace(
      '\n    targets: [',
      '\n    dependencies: [],\n    targets: ['
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withTopLevelDependencies),
      /zero external package dependencies/i
    )

    const withoutCoreTarget = realManifest.replaceAll('OrcaComputerUseMacOSCore', 'OtherCore')
    assert.throws(
      () => assertZeroExternalPackageDependencies(withoutCoreTarget),
      /OrcaComputerUseMacOSCore/
    )

    const withoutAppTarget = realManifest.replaceAll(
      'name: "OrcaComputerUseMacOS",',
      'name: "OtherApp",'
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withoutAppTarget),
      /OrcaComputerUseMacOS/
    )
  })

  it('fails closed on unexpected targets, target-level build settings, or changed paths/dependencies', () => {
    const withExtraTarget = realManifest.replace(
      '        .testTarget(',
      '        .target(\n            name: "ExtraHelper",\n            path: "Sources/ExtraHelper"\n        ),\n        .testTarget('
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withExtraTarget),
      /unexpected \.target\("ExtraHelper"\)/
    )

    const withBinaryTarget = realManifest.replace(
      '        .testTarget(',
      '        .binaryTarget(\n            name: "VendorSDK",\n            path: "VendorSDK.xcframework"\n        ),\n        .testTarget('
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withBinaryTarget),
      /unexpected \.binaryTarget\("VendorSDK"\)/
    )

    const withSystemLibrary = realManifest.replace(
      '        .testTarget(',
      '        .systemLibrary(\n            name: "CLib"\n        ),\n        .testTarget('
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withSystemLibrary),
      /unexpected \.systemLibrary\("CLib"\)/
    )

    const withSwiftSettings = realManifest.replace(
      '            path: "Sources/OrcaComputerUseMacOSCore"',
      '            path: "Sources/OrcaComputerUseMacOSCore",\n            swiftSettings: [.define("EXTRA_FLAG")]'
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withSwiftSettings),
      /does not support swiftSettings:/
    )

    const withResources = realManifest.replace(
      '            path: "Sources/OrcaComputerUseMacOS"',
      '            path: "Sources/OrcaComputerUseMacOS",\n            resources: [.process("Assets")]'
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withResources),
      /does not support resources:/
    )

    const withChangedCorePath = realManifest.replace(
      'path: "Sources/OrcaComputerUseMacOSCore"',
      'path: "Sources/CustomCore"'
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withChangedCorePath),
      /OrcaComputerUseMacOSCore path must be/
    )

    const withChangedAppPath = realManifest.replace(
      'path: "Sources/OrcaComputerUseMacOS"',
      'path: "Sources/CustomApp"'
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withChangedAppPath),
      /OrcaComputerUseMacOS path must be/
    )

    const withCoreDeps = realManifest.replace(
      '        .target(\n            name: "OrcaComputerUseMacOSCore",',
      '        .target(\n            name: "OrcaComputerUseMacOSCore",\n            dependencies: [],'
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withCoreDeps),
      /OrcaComputerUseMacOSCore must not declare dependencies/
    )

    const withChangedAppDeps = realManifest.replace(
      '            name: "OrcaComputerUseMacOS",\n            dependencies: ["OrcaComputerUseMacOSCore"],',
      '            name: "OrcaComputerUseMacOS",\n            dependencies: ["OrcaComputerUseMacOSCore", "OtherTarget"],'
    )
    assert.throws(
      () => assertZeroExternalPackageDependencies(withChangedAppDeps),
      /OrcaComputerUseMacOS dependencies must be/
    )
  })

  it('collects sorted non-empty .swift source files for core and app targets', () => {
    const coreDir = path.join(computerUseRoot, 'Sources', 'OrcaComputerUseMacOSCore')
    const appDir = path.join(computerUseRoot, 'Sources', 'OrcaComputerUseMacOS')
    const coreFiles = collectSwiftSourceFiles(coreDir)
    const appFiles = collectSwiftSourceFiles(appDir)

    assert.ok(coreFiles.length > 0, 'Expected non-empty OrcaComputerUseMacOSCore sources')
    assert.ok(
      coreFiles.every((file) => path.isAbsolute(file) && file.endsWith('.swift')),
      'Expected absolute .swift paths for core target'
    )
    assert.deepEqual(coreFiles, [...coreFiles].sort())

    assert.ok(appFiles.length > 0, 'Expected non-empty OrcaComputerUseMacOS sources')
    assert.ok(
      appFiles.some((file) => path.basename(file) === 'main.swift'),
      'Expected main.swift in app target sources'
    )
    assert.deepEqual(appFiles, [...appFiles].sort())

    const emptyDir = mkdtempSync(path.join(tmpdir(), 'orca-empty-swift-'))
    try {
      assert.throws(() => collectSwiftSourceFiles(emptyDir), /No \.swift source files found/)
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }
  })
})
