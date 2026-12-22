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
  return unknown('The launch environment is not available to verify the CLI model.')
}
