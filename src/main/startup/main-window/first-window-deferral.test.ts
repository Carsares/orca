import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electronApp = new EventEmitter()

vi.mock('electron', () => ({ app: electronApp }))
vi.mock('../../browser/hidden-helper-window', () => ({
  isHiddenHelperContents: (contents: { hidden?: boolean }) => contents.hidden === true
}))

function openWindow(webContents: { hidden?: boolean } = {}): EventEmitter {
  const window = Object.assign(new EventEmitter(), { webContents })
  electronApp.emit('browser-window-created', {}, window)
  return window
}

describe('runAfterFirstWindowShown', () => {
  beforeEach(() => {
    vi.resetModules()
    electronApp.removeAllListeners()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs deferred tasks in order, one per event-loop turn, after first paint', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    let turn = 0
    let counting = true
    const countTurns = (): void => {
      turn += 1
      if (counting) {
        setImmediate(countTurns)
      }
    }
    const ranAt: [string, number][] = []
    for (const name of ['a', 'b', 'c']) {
      runAfterFirstWindowShown(() => ranAt.push([name, turn]), 60_000)
    }
    const window = openWindow()
    setImmediate(countTurns)
    window.emit('ready-to-show')
    expect(ranAt).toEqual([])

    await vi.waitFor(() => expect(ranAt).toHaveLength(3))
    counting = false
    expect(ranAt.map(([name]) => name)).toEqual(['a', 'b', 'c'])
    const turns = ranAt.map(([, at]) => at)
    expect(new Set(turns).size).toBe(3)
  })

  it('still runs every task when no window ever shows', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    vi.useFakeTimers()
    const ran: string[] = []
    runAfterFirstWindowShown(() => ran.push('a'), 5)
    runAfterFirstWindowShown(() => {
      throw new Error('boom')
    }, 5)
    runAfterFirstWindowShown(() => ran.push('c'), 10)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await vi.advanceTimersByTimeAsync(4)
    expect(ran).toEqual([])
    await vi.advanceTimersByTimeAsync(20)
    expect(ran).toEqual(['a', 'c'])
    warn.mockRestore()
  })
  it('shares one listener per window among many tasks and runs them in order past a failure', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ran: number[] = []
    for (let index = 0; index < 20; index += 1) {
      runAfterFirstWindowShown(() => {
        ran.push(index)
        if (index === 3) {
          throw new Error('boom')
        }
      }, 60_000)
    }
    expect(electronApp.listenerCount('browser-window-created')).toBe(1)

    const window = openWindow()
    runAfterFirstWindowShown(() => ran.push(20), 60_000)
    expect(window.listenerCount('ready-to-show')).toBe(1)
    expect(window.listenerCount('closed')).toBe(1)

    window.emit('ready-to-show')
    expect(window.listenerCount('closed')).toBe(0)
    await vi.waitFor(() => expect(ran).toHaveLength(21))
    expect(ran).toEqual(Array.from({ length: 21 }, (_, index) => index))
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('moves waiting tasks to the next window when one closes before it shows', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    const ran: string[] = []
    runAfterFirstWindowShown(() => ran.push('a'), 60_000)

    const closed = openWindow()
    closed.emit('closed')
    expect(closed.listenerCount('ready-to-show')).toBe(0)

    const helper = openWindow({ hidden: true })
    expect(helper.listenerCount('ready-to-show')).toBe(0)

    const next = openWindow()
    expect(next.listenerCount('ready-to-show')).toBe(1)
    next.emit('ready-to-show')
    await vi.waitFor(() => expect(ran).toEqual(['a']))
    expect(electronApp.listenerCount('browser-window-created')).toBe(0)
  })

  it('runs a task once when its fallback fires before the window shows', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    vi.useFakeTimers()
    const ran: string[] = []
    runAfterFirstWindowShown(() => ran.push('early'), 5)
    runAfterFirstWindowShown(() => ran.push('late'), 60_000)
    const window = openWindow()
    await vi.advanceTimersByTimeAsync(10)
    expect(ran).toEqual(['early'])
    window.emit('ready-to-show')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ran).toEqual(['early', 'late'])
  })

  it('runs tasks scheduled after the first window showed in deferred turn order without waiting for another window', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    const ran: string[] = []
    runAfterFirstWindowShown(() => ran.push('initial'), 60_000)

    const window = openWindow()
    window.emit('ready-to-show')
    await vi.waitFor(() => expect(ran).toEqual(['initial']))

    let turn = 0
    let counting = true
    const countTurns = (): void => {
      turn += 1
      if (counting) {
        setImmediate(countTurns)
      }
    }
    const laterRanAt: [string, number][] = []
    setImmediate(countTurns)
    runAfterFirstWindowShown(() => laterRanAt.push(['first-late', turn]), 60_000)
    runAfterFirstWindowShown(() => laterRanAt.push(['second-late', turn]), 60_000)

    expect(laterRanAt).toEqual([])
    expect(electronApp.listenerCount('browser-window-created')).toBe(0)

    await vi.waitFor(() => expect(laterRanAt).toHaveLength(2))
    counting = false
    expect(laterRanAt.map(([name]) => name)).toEqual(['first-late', 'second-late'])
    expect(new Set(laterRanAt.map(([, at]) => at)).size).toBe(2)
    expect(electronApp.listenerCount('browser-window-created')).toBe(0)
  })

  it('stops watching for new windows when a window closes after fallback timers drained waiting tasks', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    vi.useFakeTimers()
    const ran: string[] = []
    runAfterFirstWindowShown(() => ran.push('fallback'), 5)

    const window = openWindow()
    await vi.advanceTimersByTimeAsync(10)
    expect(ran).toEqual(['fallback'])

    window.emit('closed')
    expect(window.listenerCount('ready-to-show')).toBe(0)
    expect(electronApp.listenerCount('browser-window-created')).toBe(0)
  })

  it('stops watching for new windows when a hidden helper opens after fallback timers drained waiting tasks', async () => {
    const { runAfterFirstWindowShown } = await import('./first-window-deferral')
    vi.useFakeTimers()
    const ran: string[] = []
    runAfterFirstWindowShown(() => ran.push('fallback'), 5)

    await vi.advanceTimersByTimeAsync(10)
    expect(ran).toEqual(['fallback'])

    const helper = openWindow({ hidden: true })
    expect(helper.listenerCount('ready-to-show')).toBe(0)
    expect(electronApp.listenerCount('browser-window-created')).toBe(0)
  })
})
