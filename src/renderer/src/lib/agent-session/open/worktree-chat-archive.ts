import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
export function chatArchiveKey(workspaceId: string, hostId: string = LOCAL_EXECUTION_HOST_ID) {
  return `orca.chat-archive.v1.${JSON.stringify([hostId, workspaceId])}`
}
export function archivedChats(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
  } catch {
    return []
  }
}
export function archiveChatTabs(
  workspaceId: string,
  hostId: string | undefined,
  tabs: readonly Tab[],
  hasTwin: boolean
) {
  const sessions = tabs
    .filter(
      (tab) =>
        tab.contentType === 'agent-session' &&
        tab.worktreeId === workspaceId &&
        (!hasTwin || tab.executionHostId !== undefined) &&
        (tab.executionHostId ?? LOCAL_EXECUTION_HOST_ID) === (hostId ?? LOCAL_EXECUTION_HOST_ID)
    )
    .map((tab) => tab.entityId)
  if (!sessions.length) {
    return
  }
  const key = chatArchiveKey(workspaceId, hostId)
  try {
    localStorage.setItem(key, JSON.stringify([...new Set([...sessions, ...archivedChats(key)])]))
  } catch {
    console.warn('Could not archive removed chat tab references')
  }
}
