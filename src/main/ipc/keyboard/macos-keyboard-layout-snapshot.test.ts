import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { execFileMock, accessMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  accessMock: vi.fn()
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, execFile: execFileMock }
})
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, access: accessMock }
})

vi.mock('electron', () => ({ app: { isPackaged: true } }))
const { load } = vi.hoisted(() => ({ load: vi.fn() }))
vi.mock('node:module', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createRequire: () => load
}))
describe('readMacKeyboardLayoutSnapshot', () => {
  const originalPlatform = process.platform
  const helperStdout = (inputSourceId: string): string =>
    JSON.stringify({
      inputSourceId,
      layoutSourceId: 'layout.us',
      keyCharacters: { KeyA: { unmodified: 'a', shifted: 'A' } }
    })

  const loadSnapshotModule = () => import('./macos-keyboard-layout-snapshot')
  let snapshotModule: Awaited<ReturnType<typeof loadSnapshotModule>>

  beforeEach(async () => {
    vi.resetModules()
    load.mockReset()
    vi.stubGlobal('process', Object.create(process, { resourcesPath: { value: '/fixture' } }))
    execFileMock.mockReset()
    accessMock.mockReset().mockResolvedValue(undefined)
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    snapshotModule = await loadSnapshotModule()
    snapshotModule.setMacKeyboardLayoutSnapshotInvalidationSubscribed(true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
  })

  it('retries the addon and caches only complete reads for the same keyboard type and subscription', async () => {
    accessMock.mockRejectedValue(new Error('missing'))
    load.mockImplementationOnce(() => {
      throw new Error('missing')
    })
    expect(await snapshotModule.readMacKeyboardLayoutSnapshot()).toBeNull()
    let type = 40
    let id = 'us'
    let complete = false
    load.mockReturnValue({
      keyboardType: () => type,
      read: () => ({
        keyboardType: type,
        complete,
        snapshot: { inputSourceId: id, keyCharacters: {} }
      })
    })
    const read = async () => (await snapshotModule.readMacKeyboardLayoutSnapshot())?.inputSourceId
    expect(await read()).toBe('us')
    id = 'jp'
    complete = true
    expect(await read()).toBe('jp')
    id = 'fr'
    expect(await read()).toBe('jp')
    type++
    expect(await read()).toBe('fr')
    id = 'de'
    snapshotModule.invalidateMacKeyboardLayoutSnapshot()
    expect(await read()).toBe('de')
    snapshotModule.setMacKeyboardLayoutSnapshotInvalidationSubscribed(false)
    id = 'us'
    expect(await read()).toBe('us')
    id = 'jp'
    expect(await read()).toBe('jp')
  })

  it('does not cache snapshots while invalidation is unsubscribed', async () => {
    snapshotModule.setMacKeyboardLayoutSnapshotInvalidationSubscribed(false)
    execFileMock.mockImplementation(
      (_file: string, _args: string[], _options: unknown, callback: HelperCallback) =>
        callback(null, helperStdout('input.us'))
    )

    expect((await snapshotModule.readMacKeyboardLayoutSnapshot())?.inputSourceId).toBe('input.us')
    expect((await snapshotModule.readMacKeyboardLayoutSnapshot())?.inputSourceId).toBe('input.us')
    expect(execFileMock).toHaveBeenCalledTimes(2)
  })

  it('refetches through the helper after invalidation', async () => {
    execFileMock
      .mockImplementationOnce(
        (_file: string, _args: string[], _options: unknown, callback: HelperCallback) =>
          callback(null, helperStdout('input.us'))
      )
      .mockImplementationOnce(
        (_file: string, _args: string[], _options: unknown, callback: HelperCallback) =>
          callback(null, helperStdout('input.jp'))
      )

    await snapshotModule.readMacKeyboardLayoutSnapshot()
    snapshotModule.invalidateMacKeyboardLayoutSnapshot()
    const refreshed = await snapshotModule.readMacKeyboardLayoutSnapshot()

    expect(execFileMock).toHaveBeenCalledTimes(2)
    expect(refreshed?.inputSourceId).toBe('input.jp')
  })

  it('does not cache failed helper runs', async () => {
    execFileMock
      .mockImplementationOnce(
        (_file: string, _args: string[], _options: unknown, callback: HelperCallback) =>
          callback(new Error('helper failed'), '')
      )
      .mockImplementationOnce(
        (_file: string, _args: string[], _options: unknown, callback: HelperCallback) =>
          callback(null, helperStdout('input.us'))
      )

    expect(await snapshotModule.readMacKeyboardLayoutSnapshot()).toBeNull()
    expect((await snapshotModule.readMacKeyboardLayoutSnapshot())?.inputSourceId).toBe('input.us')
    expect(execFileMock).toHaveBeenCalledTimes(2)
  })

  it('does not let a read that was in flight during invalidation repopulate the cache', async () => {
    let finishHelper!: HelperCallback
    execFileMock.mockImplementation(
      (_file: string, _args: string[], _options: unknown, callback: HelperCallback) => {
        finishHelper = callback
      }
    )

    const pending = snapshotModule.readMacKeyboardLayoutSnapshot()
    await vi.waitFor(() => expect(execFileMock).toHaveBeenCalledTimes(1))
    snapshotModule.invalidateMacKeyboardLayoutSnapshot()
    finishHelper(null, helperStdout('input.stale'))
    expect(await pending).toBeNull()

    execFileMock.mockImplementation(
      (_file: string, _args: string[], _options: unknown, callback: HelperCallback) =>
        callback(null, helperStdout('input.fresh'))
    )
    const fresh = await snapshotModule.readMacKeyboardLayoutSnapshot()

    expect(execFileMock).toHaveBeenCalledTimes(2)
    expect(fresh?.inputSourceId).toBe('input.fresh')
  })

  it('merges concurrent reads into one helper run', async () => {
    execFileMock.mockImplementation(
      (_file: string, _args: string[], _options: unknown, callback: HelperCallback) =>
        callback(null, helperStdout('input.us'))
    )

    const [first, second] = await Promise.all([
      snapshotModule.readMacKeyboardLayoutSnapshot(),
      snapshotModule.readMacKeyboardLayoutSnapshot()
    ])

    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect(first).toEqual(second)
  })
})

type HelperCallback = (error: Error | null, stdout: string) => void
