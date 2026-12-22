import { createHash } from 'node:crypto'
import { exposeUtcTimestamp } from '../../../../../../orchestration/db/utc-timestamp'
import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import type { OrchestrationDb } from '../../../../../../orchestration/db/orchestration-db'
import { recordWorkerLaunchObservation } from '../../../../../../orchestration/workers/launch/worker-launch-observation'
import type { OrchestrationWorkerLaunchReceipt } from './worker-launch-preferences'

export function verifyWorkerLaunch(
  receipt: OrchestrationWorkerLaunchReceipt
): OrchestrationWorkerLaunchReceipt {
  const { agent, model, effort } = receipt.requested
  if (!agent || (!model && !effort && !receipt.requested.speed)) {
    return receipt
  }
  const unknown = (reason: string): OrchestrationWorkerLaunchReceipt => ({
    ...receipt,
    effective: null,
    source: 'unverified',
    reason
  })
  if (!model && receipt.requested.speed) {
    return unknown('Terminal speed cannot be confirmed from a CLI model listing.')
  }
  if (!model || !['claude', 'codex', 'cursor'].includes(agent)) {
    return { ...receipt, source: 'catalog' }
  }
  // The terminal resolves its executable, account and environment after preflight.
  return unknown('The terminal has not confirmed the requested CLI model.')
}

// The running CLI reports its own model. A second CLI could resolve another account or proxy.
export function observedTerminalLaunch(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  dispatchId: string,
  handle: string,
  receipt: OrchestrationWorkerLaunchReceipt
): OrchestrationWorkerLaunchReceipt {
  const { agent, model, effort, speed } = receipt.requested
  if (receipt.source !== 'unverified' || !model || !agent) {
    return receipt
  }
  try {
    const dispatch = db.getDispatchContextById(dispatchId)
    const live = runtime.getOrchestrationDispatchAuthority(handle)
    if (
      !dispatch?.launch_token_hash ||
      !live?.paneKey ||
      !live.processIncarnation ||
      live.hostScope.kind !== 'local' ||
      live.terminalHandle !== handle ||
      dispatch.assignee_handle !== handle ||
      dispatch.assignee_pane_key !== live.paneKey ||
      dispatch.process_incarnation !== live.processIncarnation ||
      dispatch.launch_token_hash !== live.launchTokenHash
    ) {
      return receipt
    }
    const rows = runtime
      .getAgentStatusRowsForPane(live.paneKey)
      .filter((row) => !row.providerSessionOnly)
    const row = rows[0]
    if (
      rows.length !== 1 ||
      !row ||
      row.paneKey !== live.paneKey ||
      !(
        (row.evidenceObservedAt ?? row.receivedAt) >=
        Date.parse(exposeUtcTimestamp(dispatch.created_at) ?? '')
      ) ||
      (row.orchestration?.dispatchId && row.orchestration.dispatchId !== dispatchId) ||
      row.connectionId !== null ||
      (row.terminalHandle && row.terminalHandle !== handle) ||
      row.structuredHost ||
      row.executionHost === 'shared' ||
      row.isReplay ||
      row.restoredUnconfirmed ||
      row.paneSleep ||
      row.programStatusOnly ||
      row.agentType !== agent ||
      row.model !== model ||
      !row.launchToken ||
      createHash('sha256').update(row.launchToken).digest('hex') !== live.launchTokenHash
    ) {
      return receipt
    }
    const verified: OrchestrationWorkerLaunchReceipt = {
      requested: receipt.requested,
      effective: { agent, model, effort, ...(speed ? { speed: null } : {}) },
      source: 'probe',
      ...(effort ? { effortSource: 'catalog' } : {})
    }
    recordWorkerLaunchObservation(db, dispatchId, verified)
    return verified
  } catch {
    return receipt
  }
}
