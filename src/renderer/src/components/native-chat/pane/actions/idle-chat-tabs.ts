import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'

export function idleSiblingChats(
  tabs: readonly Tab[],
  current: Tab,
  read: (key: string) => AgentStatusEntry | undefined
) {
  return tabs.filter((tab) => {
    if (
      tab.contentType !== 'agent-session' ||
      tab.isPinned ||
      tab.groupId !== current.groupId ||
      tab.entityId === current.entityId ||
      tab.executionHostId !== current.executionHostId
    ) {
      return false
    }
    const status = read(chatPaneKey(tab.entityId))
    return status?.state === 'done' && status.structuredHostOwned === true
  })
}
