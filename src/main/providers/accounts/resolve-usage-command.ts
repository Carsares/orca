import type { Store } from '../../persistence/loading-store/store'
import { resolveTuiAgentLaunchEnv } from '../../../shared/agent-launch/choices/tui-agent-launch-defaults'
import { hasExplicitTuiLaunchCommand } from '../../../shared/agent-launch/startup/tui-agent-launch-command-override'
export async function resolveUsageCommand(store: Store, signal?: AbortSignal) {
  const settings = store.getSettings()
  if (!hasExplicitTuiLaunchCommand(settings, 'codex')) {
    return null
  }
  const { resolveStructuredAgentCommandAsync } =
    await import('../../native-chat/agent-launch/structured-agent-command-resolution')
  const command = await resolveStructuredAgentCommandAsync('codex', settings, { signal })
  return { ...command, env: resolveTuiAgentLaunchEnv('codex', settings) }
}
