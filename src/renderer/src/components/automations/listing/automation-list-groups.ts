import type { AutomationRunStatus } from '../../../../../shared/automations/history/automation-run'
import { pendingAutomationSetupReviewFromSummary } from '../authoring/automation-setup-review'
import type { AutomationListViewItem } from './automation-list-view'

export type AutomationListGroupId = 'attention' | 'active' | 'paused'

export type AutomationListGroup = {
  id: AutomationListGroupId
  items: AutomationListViewItem[]
}

/** Last-run outcomes that need a person: the run failed, or could not start without help. */
const ATTENTION_RUN_STATUSES: ReadonlySet<AutomationRunStatus> = new Set([
  'precheck_failed',
  'dispatch_failed',
  'skipped_needs_interactive_auth',
  'skipped_unavailable'
])

const GROUP_ORDER: readonly AutomationListGroupId[] = ['attention', 'active', 'paused']

/**
 * Enabled automations whose last run failed, couldn't start, or that can't run until someone
 * migrates them or approves changed setup. Paused automations never need attention: nothing runs.
 */
export function automationListItemNeedsAttention(
  item: AutomationListViewItem,
  needsMigration: (item: Extract<AutomationListViewItem, { kind: 'local' }>) => boolean
): boolean {
  if (!item.enabled) {
    return false
  }
  if (item.kind === 'external') {
    return item.lastRun.tone === 'failed'
  }
  const { automation, usageSummary } = item.row
  const lastRunStatus = usageSummary?.lastRunStatus
  return (
    (lastRunStatus != null && ATTENTION_RUN_STATUSES.has(lastRunStatus)) ||
    needsMigration(item) ||
    pendingAutomationSetupReviewFromSummary(automation, usageSummary) !== null
  )
}

/** Needs attention, Active, Paused; each keeps the list's sort order and empty groups drop out. */
export function groupAutomationListItems(
  items: readonly AutomationListViewItem[],
  needsAttention: (item: AutomationListViewItem) => boolean
): AutomationListGroup[] {
  const byGroup = new Map<AutomationListGroupId, AutomationListViewItem[]>(
    GROUP_ORDER.map((id) => [id, []])
  )
  for (const item of items) {
    const id: AutomationListGroupId = !item.enabled
      ? 'paused'
      : needsAttention(item)
        ? 'attention'
        : 'active'
    byGroup.get(id)!.push(item)
  }
  return GROUP_ORDER.flatMap((id) => {
    const groupItems = byGroup.get(id)!
    return groupItems.length > 0 ? [{ id, items: groupItems }] : []
  })
}

export type AutomationProjectListGroup<T> = {
  id: string
  label: string | null
  items: T[]
}

/** Preserve the incoming sort within projects. Only unassigned rows use the empty key. */
export function groupAutomationListItemsByProject<T>(
  items: readonly T[],
  projectForItem: (item: T) => { id: string; label?: string } | null
): AutomationProjectListGroup<T>[] {
  const groups = new Map<string, AutomationProjectListGroup<T>>()
  const ungrouped: T[] = []
  for (const item of items) {
    const project = projectForItem(item)
    if (!project?.id) {
      ungrouped.push(item)
      continue
    }
    const { id, label } = project
    const group = groups.get(id)
    if (group) {
      group.items.push(item)
      if (!group.label && label) {
        group.label = label
      }
    } else {
      groups.set(id, { id, label: label || null, items: [item] })
    }
  }
  const result = [...groups.values()]
  if (ungrouped.length > 0) {
    result.push({ id: '', label: null, items: ungrouped })
  }
  return result
}
