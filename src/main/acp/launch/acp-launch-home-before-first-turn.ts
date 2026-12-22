import {
  agentSessionAccountHomesEqual,
  type AgentSessionAccountHome
} from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentLaunchPartResolver } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import type { AcpLaunchSpec } from './acp-launch-contract'
import { selectAcpHostAccountHome } from './acp-launch-command'
import { overlayWithScrubbedProxyEnv } from '../../runtime/agent-session/environment/structured-agent-launch-env'
import type { AcpLaunchInvocationDeps } from './acp-structured-launch-resolution'

type LaunchBasis = Parameters<StructuredAgentLaunchPartResolver<unknown>>[0]

/** A chat that hasn't started a conversation follows the agent's current selection (Antigravity's
 *  saved sign-in method), so a method picked before its first turn applies to it. One with a
 *  conversation keeps the home that conversation lives in. */
export async function homeBeforeFirstTurn(
  agentSpec: AcpLaunchSpec,
  record: AgentSessionRecord,
  basis: Pick<LaunchBasis, 'environment' | 'commandSettings'>,
  dataDirectory: string,
  launchEnv?: Readonly<Record<string, string>>
): Promise<AgentSessionAccountHome | null> {
  const backend = agentSpec.hostBackend
  if (
    !backend?.followsSelectionBeforeFirstTurn ||
    record.providerHandleChain.length > 0 ||
    !backend.pins(record.accountHome)
  ) {
    return null
  }
  const selected = await selectAcpHostAccountHome(
    agentSpec,
    // The agent's own environment, so a per-agent HOME picks the same home the launch uses.
    await basis.environment(),
    dataDirectory,
    basis.commandSettings?.() ?? {},
    launchEnv ? { launchEnv } : undefined
  )
  return selected && !agentSessionAccountHomesEqual(selected, record.accountHome) ? selected : null
}

/** The home a start of this chat would use now, for work done for it before it starts. */
export async function acpChatHomeNow(
  agentSpec: AcpLaunchSpec,
  record: AgentSessionRecord,
  deps: Pick<
    AcpLaunchInvocationDeps,
    'resolveEnvironment' | 'resolveLaunchEnv' | 'resolveCommandSettings' | 'dataDirectory'
  >
): Promise<AgentSessionAccountHome> {
  const launchEnv = deps.resolveLaunchEnv?.(agentSpec.agent)
  const basis = {
    environment: async () =>
      overlayWithScrubbedProxyEnv(
        await deps.resolveEnvironment(),
        launchEnv,
        launchEnv,
        process.platform
      ),
    commandSettings: () => deps.resolveCommandSettings?.() ?? {}
  }
  return (
    (await homeBeforeFirstTurn(agentSpec, record, basis, deps.dataDirectory, launchEnv)) ??
    record.accountHome
  )
}
