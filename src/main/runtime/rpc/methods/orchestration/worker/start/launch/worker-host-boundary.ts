import type { WorkerStartInput } from '../worker-start-input'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../../../../../../shared/agent-session/identity/orca-session-address-prefix'
import { ORCHESTRATION_SESSION_CALLER_ERROR_CODES as SESSION_CODES } from '../../../../../../../../shared/orchestration/orchestration-session-caller-codes'
export function checkWorkerHost(params: WorkerStartInput) {
  if (params.on && params.terminal?.startsWith(ORCA_SESSION_ADDRESS_PREFIX)) {
    // Refused here, before any remote call: an Orca session ID names a chat only on its own host.
    throw new OrchestrationError(
      SESSION_CODES.hostBoundary,
      `${params.terminal} names a chat by its Orca session ID, which identifies it only on the host that runs it. Run worker-start on that host. No effects were applied.`,
      { effectsApplied: false }
    )
  }
}
