import type { Automation } from '../../shared/automations/automation-definition'
import type { AutomationRun } from '../../shared/automations/history/automation-run'
import type { BotActivityHost } from './bot-activity-host'

/** The automations' runs, each automation's newest first, in the automations' order. */
export function automationRuns(
  host: Pick<BotActivityHost, 'automationRuns'>,
  automations: readonly Automation[]
): AutomationRun[] {
  // Unreadable run history must not hide the rest of Activity.
  try {
    const runsByAutomation = host.automationRuns(automations.map((automation) => automation.id))
    return automations.flatMap((automation) => runsByAutomation.get(automation.id) ?? [])
  } catch (error) {
    console.error('[bots] failed to read automation runs for Activity:', error)
    return []
  }
}
