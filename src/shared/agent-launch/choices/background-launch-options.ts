import type { AgentLaunchChoices } from './agent-launch-choices'
import type { TuiAgent } from '../catalog/tui-agent'
import type { AgentLaunchPreferences } from '../../agent-session/lifecycle/operations/agent-session-host-authority'

type Options = Readonly<Record<string, string>>
export function backgroundLaunchOptions(
  agent: TuiAgent,
  defaults: AgentLaunchChoices | undefined,
  own?: Options
): Record<string, string> {
  if (agent !== 'claude' && agent !== 'codex') {
    return { ...own }
  }
  const saved = defaults?.[agent]
  const model = own?.model ?? saved?.model
  const options = saved?.model && saved.model !== model ? undefined : saved?.options
  const effort = own?.effort ?? options?.effort
  const speed = own?.fastMode !== undefined || own?.serviceTier !== undefined ? own : options
  const tier = agent === 'codex' ? speed?.serviceTier : undefined
  return {
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(tier
      ? { serviceTier: tier }
      : speed?.fastMode === 'true' || speed?.fastMode === 'false'
        ? { fastMode: speed.fastMode }
        : {}),
    ...own
  }
}

export function workerTerminalOptions(
  preferences: (AgentLaunchPreferences & { fastMode?: boolean; serviceTier?: string }) | undefined
) {
  if (!preferences || (preferences.fastMode === undefined && !preferences.serviceTier)) {
    return undefined
  }
  return { ...preferences }
}
