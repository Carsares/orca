import { uptime } from 'node:os'
import type { AgentProcessIdentity } from '../../../../shared/agent-status/process/agent-process-presence'

/** When a finish mark reached noteCommandFinished, on the Linux boot clock process start times are counted on.
 *  It can trail the real stop by the stream's delay, so a same-type agent started in that gap still dates before it
 *  and can merge with an earlier stop that has no process identity. */
export type StopMoment = { uptimeTicks?: number }

/** Linux reports start times in USER_HZ ticks, 100 on every architecture Node runs on. */
const LINUX_TICKS_PER_SECOND = 100

export function stopMomentNow(): StopMoment {
  if (process.platform !== 'linux') {
    return {}
  }
  const seconds = uptime()
  if (!Number.isFinite(seconds) || seconds < 0) {
    return {}
  }
  // Node's os.uptime() matches /proc/uptime to 10ms; Bun rounds up to whole seconds, so step back 1s
  // conservatively so no process started after the stop can ever date before it.
  const floorSeconds = 'Bun' in globalThis ? Math.max(0, Math.floor(seconds) - 1) : seconds
  return { uptimeTicks: Math.floor(floorSeconds * LINUX_TICKS_PER_SECOND) }
}

/** Whether the process provably started before the moment. No proof keeps two stopped jobs apart: a hold left
 *  after its agent exits refuses one Resume, while a merged one could offer a Resume of a session still stopped.
 *  Only Linux has proof: macOS and Windows date starts on the wall clock, which a clock step can move. */
export function agentProcessStartedBefore(
  identity: AgentProcessIdentity,
  moment: StopMoment
): boolean {
  if (identity.platform !== 'linux' || process.platform !== 'linux') {
    return false
  }
  // Start ticks and uptime both count the boot clock in hundredths, which no wall-clock step moves.
  const ticks = /^[^:]+:(\d+)$/.exec(identity.startTime)?.[1]
  return (
    ticks !== undefined && moment.uptimeTicks !== undefined && Number(ticks) < moment.uptimeTicks
  )
}
