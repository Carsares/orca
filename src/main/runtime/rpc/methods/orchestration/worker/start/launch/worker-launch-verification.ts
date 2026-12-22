import type { OrchestrationWorkerLaunchReceipt } from './worker-launch-preferences'
import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'

export async function verifyWorkerLaunch(
  runtime: Pick<OrcaRuntimeService, 'detectProjectLaunchContext' | 'getWorkerLaunchSettings'>,
  repo: string | undefined,
  receipt: OrchestrationWorkerLaunchReceipt
): Promise<OrchestrationWorkerLaunchReceipt> {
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
  const settings = runtime.getWorkerLaunchSettings?.()
  if (!repo || !settings || settings.agentCmdOverrides?.[agent]?.trim()) {
    return unknown('No matching local CLI probe for this launch.')
  }
  const context = await runtime.detectProjectLaunchContext(repo, agent).catch(() => null)
  const host = context?.executionContext
  if (
    host?.kind !== 'host' ||
    host.projectRuntime.status !== 'resolved' ||
    host.projectRuntime.runtime.kind === 'wsl'
  ) {
    return unknown('Execution host not verified locally.')
  }
  const { discoverCommitMessageModelsLocal } =
    await import('../../../../../../../text-generation/commit-message-text-generation')
  const result = await discoverCommitMessageModelsLocal(agent, process.env).catch(() => null)
  if (!result?.success || result.catalogOrigin !== 'probe') {
    return unknown('Installed CLI model listing unavailable.')
  }
  const listed = result.models.find((row) => row.id === model)
  if (!listed) {
    throw new OrchestrationError(
      'invalid_argument',
      `The installed ${agent} CLI does not list model "${model}".`
    )
  }
  const checkEffort = agent === 'claude' && Boolean(listed.thinkingLevels?.length)
  if (effort && checkEffort && !listed.thinkingLevels?.some((level) => level.id === effort)) {
    throw new OrchestrationError(
      'invalid_argument',
      `The installed CLI does not offer effort "${effort}" for "${model}".`
    )
  }
  return {
    ...receipt,
    effective: {
      agent,
      model: listed.id,
      effort,
      ...(receipt.requested.speed ? { speed: null } : {})
    },
    source: 'probe',
    ...(effort ? { effortSource: checkEffort ? 'probe' : 'catalog' } : {})
  }
}
