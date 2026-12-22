import type { ChildProcess } from 'node:child_process'
import type { AiVaultServiceReadyWaiter } from './session-scanner-service-client-state'
export function settleAiVaultServiceReadyWaiter(
  waiter: AiVaultServiceReadyWaiter | null,
  outcome: { ok: true; child: ChildProcess } | { ok: false; error: Error }
): boolean {
  if (!waiter) {
    return false
  }
  clearTimeout(waiter.timer)
  if (outcome.ok) {
    waiter.resolve(outcome.child)
  } else {
    waiter.reject(outcome.error)
  }
  return true
}
