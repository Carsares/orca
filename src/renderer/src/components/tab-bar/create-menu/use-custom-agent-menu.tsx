import { TerminalSquare } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { persistAgentLaunchTabOrder } from '@/lib/agent-session/launch/pane/launch-agent-tab-order'
import {
  firstExecutableToken,
  normalizeCustomTuiAgents
} from '../../../../../shared/agent-launch/catalog/custom-tui-agents'
import type { TabCreateMenuOption } from './tab-create-menu-options'

export function useCustomAgentMenu(
  enabled: boolean,
  worktreeId: string,
  groupId: string,
  focus: (id: string) => void
) {
  const presets = useAppStoreKey('settings', (s) => s?.customTuiAgents)
  const agents = enabled ? normalizeCustomTuiAgents(presets) : []
  const options: TabCreateMenuOption[] = agents.map((a) => ({
    kind: 'custom-agent',
    label: a.label,
    id: a.id,
    keywords: ['agent', firstExecutableToken(a.command)]
  }))
  const launch = (id: string) => {
    const agent = agents.find((a) => a.id === id)
    if (!agent) {
      return
    }
    const tab = appStoreActions.createTab(worktreeId, groupId, undefined, {
      quickCommandLabel: agent.label,
      pendingStartup: { command: agent.command }
    })
    appStoreActions.setActiveTabType('terminal', worktreeId)
    persistAgentLaunchTabOrder(worktreeId, tab.id)
    focus(tab.id)
  }
  return {
    options,
    launch,
    items: agents.map((a) => (
      <DropdownMenuItem key={a.id} onSelect={() => launch(a.id)}>
        <TerminalSquare className="size-4" />
        <span className="truncate">{a.label}</span>
      </DropdownMenuItem>
    ))
  }
}
