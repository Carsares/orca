import { appStoreActions } from '@/store/actions'
import { persistAgentLaunchTabOrder } from '../pane/launch-agent-tab-order'
import type { CustomTuiAgent } from '../../../../../../shared/agent-launch/catalog/custom-tui-agents'

export function launchCustomTuiAgent(
  agent: CustomTuiAgent,
  worktreeId: string,
  groupId?: string
): string {
  const tab = appStoreActions.createTab(worktreeId, groupId, undefined, {
    quickCommandLabel: agent.label,
    pendingStartup: { command: agent.command }
  })
  appStoreActions.setActiveTabType('terminal', worktreeId)
  persistAgentLaunchTabOrder(worktreeId, tab.id)
  return tab.id
}
