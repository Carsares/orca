import { TerminalSquare } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useEffect, useState } from 'react'
import { launchCustomTuiAgent } from '@/lib/agent-session/launch/new-tab/launch-custom-tui-agent'
import { useAgentDetectionTargetForWorktree } from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import { useAppStore } from '@/store/index'
import { getLocalAgentPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import { useTranslate } from '@/i18n/use-translate'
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
  const t = useTranslate()
  const target = useAgentDetectionTargetForWorktree(worktreeId)
  const [detected, setDetected] = useState<string[]>()
  useEffect(() => {
    let current = true
    setDetected(undefined)
    if (
      enabled &&
      presets?.length &&
      target?.kind === 'local' &&
      window.api?.preflight?.detectAgents
    ) {
      const context = getLocalAgentPreflightContext(
        useAppStore.getState(),
        undefined,
        undefined,
        worktreeId
      )
      void window.api.preflight
        .detectAgents({ ...context, customOnly: true })
        .then((ids) => {
          if (current) {
            setDetected(ids)
          }
        })
        .catch(() => {})
    }
    return () => {
      current = false
    }
  }, [enabled, presets, target, worktreeId])
  const agents = enabled
    ? normalizeCustomTuiAgents(presets).sort(
        (a, b) =>
          Number(Boolean(b.newTabDefault)) - Number(Boolean(a.newTabDefault)) ||
          a.label.localeCompare(b.label)
      )
    : []
  const options: TabCreateMenuOption[] = agents.map((a) => ({
    kind: 'custom-agent',
    label: a.label,
    id: a.id,
    keywords: [t('agents.custom.keyword', 'agent'), firstExecutableToken(a.command)]
  }))
  const launch = (id: string) => {
    const agent = agents.find((a) => a.id === id)
    if (!agent) {
      return
    }
    focus(launchCustomTuiAgent(agent, worktreeId, groupId))
  }
  return {
    options,
    launch,
    items: agents.map((a) => (
      <DropdownMenuItem key={a.id} onSelect={() => launch(a.id)}>
        <TerminalSquare className="size-4" />
        <span className="truncate">{a.label}</span>
        {detected && !detected.includes(a.id) ? (
          <span className="ml-auto text-xs text-muted-foreground">
            {t('agents.custom.notDetected', 'Not detected')}
          </span>
        ) : null}
      </DropdownMenuItem>
    ))
  }
}
