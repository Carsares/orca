import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { Automation } from '../../../shared/automations/automation-definition'
import { backgroundLaunchOptions } from '../../../shared/agent-launch/choices/background-launch-options'
export function automationDefaultOptions(
  runtime: OrcaRuntimeService,
  automation: Automation,
  options?: Readonly<Record<string, string>>
) {
  const agent = automation.agentId
  if (
    (agent !== 'claude' && agent !== 'codex') ||
    automation.agentArgs?.trim() ||
    automation.extraAgentArgs?.trim()
  ) {
    return options
  }
  const result = backgroundLaunchOptions(
    agent,
    runtime.requireStore().getSettings().agentLaunchChoices,
    options
  )
  return Object.keys(result).length ? result : options
}
