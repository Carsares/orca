import { isTuiAgent } from '../../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { backgroundLaunchOptions } from '../../../../../../../../shared/agent-launch/choices/background-launch-options'
import type { AgentLaunchChoices } from '../../../../../../../../shared/agent-launch/choices/agent-launch-choices'
import { readStructuredAgentSessionRecord } from '../../../../../../orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'
import type { OrchestrationEntryCaller } from '../../../../../../orchestration/addressing/orchestration-caller-identity'
import type { WorkerStartInput } from '../worker-start-input'

export function workerLaunchDefaults(
  params: WorkerStartInput,
  caller: OrchestrationEntryCaller | undefined,
  defaults: AgentLaunchChoices | undefined
): WorkerStartInput {
  if (params.terminal || params.on) {
    if (params.speed) {
      throw new OrchestrationError(
        'invalid_argument',
        'Set speed on the execution host when starting a new worker.'
      )
    }
    return params
  }
  const parent =
    caller && caller.kind !== 'peer' ? readStructuredAgentSessionRecord(caller.sessionId) : null
  const agent = params.agent ?? parent?.provider
  if (!isTuiAgent(agent) || (agent !== 'claude' && agent !== 'codex')) {
    if (params.speed) {
      throw new OrchestrationError('invalid_argument', 'Worker speed requires Claude or Codex.')
    }
    return params
  }
  const inherited = agent === parent?.provider ? parent.options : undefined
  const model = params.model ?? inherited?.model
  const compatible = !params.model || params.model === inherited?.model
  const own: Record<string, string> = {}
  if (model) {
    own.model = model
  }
  if (compatible && inherited) {
    for (const name of ['effort', 'fastMode', 'serviceTier']) {
      if (inherited[name] !== undefined) {
        own[name] = inherited[name]
      }
    }
  }
  const selected = backgroundLaunchOptions(agent, defaults, own)
  if (params.speed === 'ultrafast' && agent !== 'codex') {
    throw new OrchestrationError('invalid_argument', 'Ultrafast requires Codex.')
  }
  const speed =
    params.speed ??
    (agent === 'codex' ? selected.serviceTier : undefined) ??
    (selected.fastMode === 'true' ? 'fast' : selected.fastMode === 'false' ? 'default' : undefined)
  return {
    ...params,
    agent,
    model: selected.model,
    effort: params.effort ?? (selected.model ? selected.effort : undefined),
    resolvedSpeed: speed
  }
}

export function sessionSpeed(
  options: Readonly<Record<string, string>> | undefined,
  requested?: string | null
) {
  const speed =
    options?.serviceTier ??
    (options?.fastMode === 'true' ? 'fast' : options?.fastMode === 'false' ? 'default' : null)
  return speed || requested ? { speed } : {}
}
