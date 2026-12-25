import { app, type BrowserWindow } from 'electron'
import { isHiddenHelperContents } from '../../browser/hidden-helper-window'

const pendingTasks: (() => void)[] = []
let draining = false

// One task per macrotask: on cold Windows each first require can block for seconds under Defender,
// and running them all in one tick froze the fresh window into "Not Responding".
function runNextDeferredTask(): void {
  const task = pendingTasks.shift()
  if (!task) {
    draining = false
    return
  }
  // Catch deferred failures because uncaughtException is fatal outside the readiness chain.
  try {
    task()
  } catch (error) {
    console.warn('[startup] deferred first-window task failed', error)
  }
  setImmediate(runNextDeferredTask)
}

function enqueueDeferredTask(task: () => void): void {
  pendingTasks.push(task)
  if (!draining) {
    draining = true
    // Yield so the window paints first.
    setImmediate(runNextDeferredTask)
  }
}

// Shared by every caller so a window carries one listener, however many tasks are waiting for it.
const waitingForWindow = new Set<() => void>()
let watching = false
let firstWindowShown = false

function releaseWaitingTasks(): void {
  watching = false
  const released = [...waitingForWindow]
  waitingForWindow.clear()
  for (const run of released) {
    run()
  }
}

function watchFirstWindow(window: BrowserWindow): void {
  const onShown = (): void => {
    firstWindowShown = true
    window.removeListener('closed', onClosed)
    releaseWaitingTasks()
  }
  // A window closed before its first paint leaves the tasks to the next one.
  const onClosed = (): void => {
    window.removeListener('ready-to-show', onShown)
    if (waitingForWindow.size > 0) {
      waitForAppWindow()
    } else {
      watching = false
    }
  }
  window.once('ready-to-show', onShown)
  window.once('closed', onClosed)
}

function waitForAppWindow(): void {
  app.once('browser-window-created', (_event: Electron.Event, window: BrowserWindow) => {
    // A hidden helper (such as a launch cookie restore's) is not the first app window.
    if (isHiddenHelperContents(window.webContents)) {
      if (waitingForWindow.size > 0) {
        waitForAppWindow()
      } else {
        watching = false
      }
      return
    }
    watchFirstWindow(window)
  })
}

/** Defer noncritical disk/probe work until first paint; fallback handles headless serve and GPU failures that never emit ready-to-show. */
export function runAfterFirstWindowShown(task: () => void, fallbackMs: number): void {
  if (firstWindowShown) {
    enqueueDeferredTask(task)
    return
  }
  const run = (): void => {
    clearTimeout(fallback)
    waitingForWindow.delete(run)
    enqueueDeferredTask(task)
  }
  const fallback = setTimeout(run, fallbackMs)
  fallback.unref?.()
  waitingForWindow.add(run)
  if (!watching) {
    watching = true
    waitForAppWindow()
  }
}
