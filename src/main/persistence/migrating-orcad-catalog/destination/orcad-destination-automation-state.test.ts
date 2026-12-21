import { describe, expect, it } from 'vitest'
import type {
  AutomationRun,
  AutomationRunStatus
} from '../../../../shared/automations/history/automation-run'
import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import { prepareOrcadMigrationAutomationState } from './orcad-destination-automation-state'

function makeRuns(prefix: string, status: AutomationRunStatus, count: number): AutomationRun[] {
  return Array.from(
    { length: count },
    (_, i) =>
      ({
        id: `${prefix}-${i}`,
        automationId: 'auto-1',
        status,
        createdAt: i,
        scheduledFor: i
      }) as AutomationRun
  )
}

const state = { automations: [{ id: 'auto-1' }], automationRuns: [] } as unknown as PersistedState

describe('prepareOrcadMigrationAutomationState run capacity', () => {
  it('accepts legacy histories with 100 skipped checks', () => {
    expect(
      prepareOrcadMigrationAutomationState([], makeRuns('skip', 'skipped_precheck', 100), state)
        .newRuns
    ).toHaveLength(100)
  })
  it('accepts a full retained history including the skipped_precheck allowance', () => {
    const runs = [
      ...makeRuns('real', 'completed', 100),
      ...makeRuns('skip', 'skipped_precheck', 10)
    ]
    expect(() => prepareOrcadMigrationAutomationState([], runs, state)).not.toThrow()
  })

  it('still rejects more completed runs than retention keeps', () => {
    const runs = makeRuns('real', 'completed', 100 + 1)
    expect(() => prepareOrcadMigrationAutomationState([], runs, state)).toThrow(
      'orcad_migration_dormant_automation_run_capacity:auto-1'
    )
  })
})
