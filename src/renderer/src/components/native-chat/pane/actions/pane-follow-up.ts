import { useSyncExternalStore } from 'react'
type Pane = { tabId: string; sessionId: string }
const choices = new Map<string, boolean>()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function key(pane: Pane) {
  return JSON.stringify([pane.tabId, pane.sessionId])
}
export function paneQueueOverride(pane: Pane) {
  return choices.get(key(pane))
}
export function usePaneQueueOverride(pane: Pane) {
  return useSyncExternalStore(subscribe, () => paneQueueOverride(pane))
}
export function setPaneFollowUp(pane: Pane, value: string) {
  choices.delete(key(pane))
  if (value === 'queue' || value === 'steer') {
    choices.set(key(pane), value === 'queue')
    if (choices.size > 512) {
      const oldest = choices.keys().next()
      if (!oldest.done) {
        choices.delete(oldest.value)
      }
    }
  }
  for (const listener of listeners) {
    listener()
  }
}
