import { create } from 'zustand'
import {
  sortArchivedWorktreeChatEntries,
  upsertArchivedWorktreeChatEntries
} from '../../../../shared/archived-worktree-chats/archived-worktree-chat-serialization'
import type { ArchivedWorktreeChatEntry } from '../../../../shared/archived-worktree-chats/archived-worktree-chat-types'

const EXPANDED_GROUPS_STORAGE_KEY = 'orca.archived-worktree-chats.expanded.v1'

function loadExpandedGroups(): Record<string, boolean> {
  if (typeof window === 'undefined') {
    return {}
  }
  try {
    const raw = window.localStorage.getItem(EXPANDED_GROUPS_STORAGE_KEY)
    if (!raw) {
      return {}
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const result: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) {
        result[key] = true
      }
    }
    return result
  } catch {
    return {}
  }
}

function saveExpandedGroups(expanded: Record<string, boolean>): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(EXPANDED_GROUPS_STORAGE_KEY, JSON.stringify(expanded))
  } catch {
    // Ignore storage quota or private-mode failures for purely visual collapse state.
  }
}

function getArchivedWorktreeChatsBridge() {
  return typeof window !== 'undefined' ? window.api?.archivedWorktreeChats : undefined
}

let hydratePromise: Promise<void> | null = null
let saveQueue: Promise<void> = Promise.resolve()

function enqueueSave<T>(operation: () => Promise<T>): Promise<T> {
  const result = saveQueue.then(operation)
  saveQueue = result.then(
    () => undefined,
    () => undefined
  )
  return result
}

function persistEntries(): void {
  void enqueueSave(async () => {
    const bridge = getArchivedWorktreeChatsBridge()
    const state = useArchivedWorktreeChatsStore.getState()
    if (bridge && state.hydrated) {
      await bridge.save(state.entries)
    }
  }).catch((error: unknown) => {
    console.warn('[archived-worktree-chats] failed to persist entries:', error)
  })
}

export function withPersistedArchive<T>(
  incoming: readonly ArchivedWorktreeChatEntry[],
  assertCurrent: () => void,
  remove: () => Promise<T>,
  keepArchive: (result: T) => boolean,
  uncertainOutcome: (error: unknown) => boolean
): Promise<T> {
  if (!incoming.length) {
    return remove()
  }
  return enqueueSave(async () => {
    const bridge = getArchivedWorktreeChatsBridge()
    if (!bridge) {
      throw new Error('Chat archive storage is unavailable')
    }
    const store = useArchivedWorktreeChatsStore
    await store.getState().hydrate()
    const { hydrated, entries } = store.getState()
    if (!hydrated) {
      throw new Error('Could not load chat archive')
    }
    assertCurrent()
    const next = upsertArchivedWorktreeChatEntries(entries, incoming)
    const ids = new Set(next.map((entry) => entry.id))
    if (incoming.some((entry) => !ids.has(entry.id))) {
      throw new Error('Chat archive capacity exceeded')
    }
    const saved = await bridge.save(next)
    let keep = false
    try {
      const persisted = new Map(saved.entries.map((entry) => [entry.id, entry]))
      if (
        incoming.some((entry) => persisted.get(entry.id)?.executionHostId !== entry.executionHostId)
      ) {
        throw new Error('Chat archive write was not confirmed')
      }
      assertCurrent()
      try {
        const result = await remove()
        keep = keepArchive(result)
        return result
      } catch (error) {
        keep = uncertainOutcome(error)
        throw error
      }
    } finally {
      // Hold subsequent saves until cancellation can no longer restore the old snapshot.
      if (keep) {
        store.setState((state) => ({
          entries: upsertArchivedWorktreeChatEntries(state.entries, incoming)
        }))
      } else {
        await bridge.save(entries)
      }
    }
  })
}

export type ArchivedWorktreeChatsState = {
  entries: ArchivedWorktreeChatEntry[]
  hydrated: boolean
  expandedGroupKeys: Record<string, boolean>
  previewEntryId: string | null
  hydrate: () => Promise<void>
  removeEntry: (id: string) => void
  markResumed: (id: string, timestamp?: number) => void
  toggleGroupExpanded: (groupKey: string) => void
  openPreview: (id: string) => void
  closePreview: () => void
  resetForTests: () => void
}

export const useArchivedWorktreeChatsStore = create<ArchivedWorktreeChatsState>((set, get) => ({
  entries: [],
  hydrated: false,
  expandedGroupKeys: loadExpandedGroups(),
  previewEntryId: null,

  hydrate: async () => {
    if (get().hydrated) {
      return
    }
    if (hydratePromise) {
      return hydratePromise
    }
    const bridge = getArchivedWorktreeChatsBridge()
    if (!bridge) {
      return
    }
    hydratePromise = bridge
      .load()
      .then((snapshot) => {
        set({ entries: [...snapshot.entries], hydrated: true })
      })
      .catch((error: unknown) => {
        console.warn('[archived-worktree-chats] failed to load archived chats:', error)
      })
      .finally(() => {
        hydratePromise = null
      })
    return hydratePromise
  },

  removeEntry: (id) => {
    set((state) => {
      const next = state.entries.filter((entry) => entry.id !== id)
      if (next.length === state.entries.length) {
        return state
      }
      return {
        entries: next,
        previewEntryId: state.previewEntryId === id ? null : state.previewEntryId
      }
    })
    persistEntries()
  },

  markResumed: (id, timestamp = Date.now()) => {
    set((state) => {
      let changed = false
      const next = state.entries.map((entry) => {
        if (entry.id !== id) {
          return entry
        }
        changed = true
        return { ...entry, lastResumedAt: timestamp }
      })
      return changed ? { entries: sortArchivedWorktreeChatEntries(next) } : state
    })
    persistEntries()
  },

  toggleGroupExpanded: (groupKey) => {
    set((state) => {
      const next = { ...state.expandedGroupKeys }
      if (next[groupKey]) {
        delete next[groupKey]
      } else {
        next[groupKey] = true
      }
      saveExpandedGroups(next)
      return { expandedGroupKeys: next }
    })
  },

  openPreview: (id) => set({ previewEntryId: id }),

  closePreview: () => set({ previewEntryId: null }),

  resetForTests: () => {
    hydratePromise = null
    set({
      entries: [],
      hydrated: false,
      expandedGroupKeys: {},
      previewEntryId: null
    })
  }
}))
