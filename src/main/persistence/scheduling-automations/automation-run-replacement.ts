import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import {
  isUnresolvedScheduledRun,
  MAX_AUTOMATION_RUNS_PER_AUTOMATION,
  pruneAutomationRuns
} from '../../../shared/automations/history/automation-run-retention'
import { replaceAutomationRunById } from '../loading-store/automation-state/automation-runs-change-tracker'

export function replaceRunWithRetention(
  runs: readonly AutomationRun[],
  current: AutomationRun,
  updated: AutomationRun
): ReturnType<typeof replaceAutomationRunById> {
  const result = replaceAutomationRunById(runs, current.id, updated)
  if (
    !isUnresolvedScheduledRun(current) ||
    isUnresolvedScheduledRun(updated) ||
    runs.length <= MAX_AUTOMATION_RUNS_PER_AUTOMATION
  ) {
    return result
  }
  const group = result.nextRuns.filter((run) => run.automationId === updated.automationId)
  if (group.length <= MAX_AUTOMATION_RUNS_PER_AUTOMATION) {
    return result
  }
  const kept = pruneAutomationRuns(group)
  if (kept.length === group.length) {
    return result
  }
  const survivors = new Set(kept)
  const removed = new Set(group.filter((run) => !survivors.has(run)))
  return {
    nextRuns: result.nextRuns.filter((run) => !removed.has(run)),
    delta:
      result.delta && survivors.has(updated)
        ? { ...result.delta, deletes: Array.from(removed, (run) => run.id) }
        : null
  }
}
