import { isAgentSessionCreateAdmissionRefusal } from '../../../../../shared/agent-session/failures/agent-session-definitive-refusal'
import type { AgentSessionWireRefusal } from '../../../../../shared/agent-session/failures/agent-session-wire-refusals'
/** The create proved it changed nothing: refused before commit, or an attach admission refusal
 *  that carries the attempt proof (the renderer trusts the same proof). */
export function createRefusedBeforeCommit(created: {
  beforeCommit?: true
  refusal: AgentSessionWireRefusal
}): boolean {
  return (
    created.beforeCommit === true ||
    (created.refusal.createAttemptRefusedBeforeCommit === true &&
      isAgentSessionCreateAdmissionRefusal(created.refusal))
  )
}
