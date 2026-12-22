import type { AutomationPrecheck } from '../automation-definition'
import type { AutomationPrecheckResult } from '../history/automation-run'

export const DEFAULT_AUTOMATION_PRECHECK_TIMEOUT_SECONDS = 60
export const MAX_AUTOMATION_PRECHECK_TIMEOUT_SECONDS = 600
export const MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS = 4000

export function normalizeAutomationPrecheckTimeoutSeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_AUTOMATION_PRECHECK_TIMEOUT_SECONDS
  }
  return Math.min(MAX_AUTOMATION_PRECHECK_TIMEOUT_SECONDS, Math.max(1, Math.floor(value)))
}

export function normalizeAutomationPrecheck(
  precheck: AutomationPrecheck | null | undefined
): AutomationPrecheck | null {
  const command = typeof precheck?.command === 'string' ? precheck.command.trim() : ''
  if (!command) {
    return null
  }
  return {
    command,
    timeoutSeconds: normalizeAutomationPrecheckTimeoutSeconds(precheck?.timeoutSeconds)
  }
}

export function formatAutomationPrecheckTimeout(seconds: number): string {
  return `${seconds}s`
}

export function didAutomationPrecheckPass(
  result: AutomationPrecheckResult | null | undefined
): boolean {
  return Boolean(result && !result.timedOut && !result.error && result.exitCode === 0)
}

// The shell could not run the command: not executable or not found (126, 127), cmd.exe's not recognized (9009).
const COMMAND_DID_NOT_RUN_EXIT_CODES: ReadonlySet<number> = new Set([126, 127, 9009])
// Python's traceback header, and the version line Node.js prints after an uncaught exception.
const UNCAUGHT_EXCEPTION_LINES = [
  /Traceback \(most recent call last\):\r?$/m,
  /^Node\.js v\d+\.\d+\.\d+\r?$/m
]

/** Ended without choosing to skip: an uncaught exception, a command that could not run, or no exit code. */
export function didAutomationPrecheckCrash(result: AutomationPrecheckResult): boolean {
  if (result.timedOut || result.error || result.exitCode === 0) {
    return false
  }
  return (
    result.exitCode === null ||
    COMMAND_DID_NOT_RUN_EXIT_CODES.has(result.exitCode) ||
    result.uncaughtException === true ||
    UNCAUGHT_EXCEPTION_LINES.some((line) => line.test(result.stderr))
  )
}

const MAX_SCANNED_PARTIAL_LINE_CHARS = 512

/** Watches all of a precheck's stderr for an uncaught-exception line, since only its tail is kept
 *  and a long traceback can push its header out of that tail. */
export function createPrecheckUncaughtExceptionScanner(): {
  write: (text: string) => void
  seen: () => boolean
} {
  let partial = ''
  let seen = false
  const test = (line: string): boolean => UNCAUGHT_EXCEPTION_LINES.some((re) => re.test(line))
  return {
    write: (text) => {
      if (seen) {
        return
      }
      const lines = `${partial}${text}`.split('\n')
      partial = (lines.pop() ?? '').slice(-MAX_SCANNED_PARTIAL_LINE_CHARS)
      seen = lines.some(test)
    },
    seen: () => seen || test(partial)
  }
}

export function formatAutomationPrecheckFailure(result: AutomationPrecheckResult): string {
  if (result.timedOut) {
    return `Precheck timed out after ${formatAutomationPrecheckTimeout(
      Math.max(1, Math.round(result.durationMs / 1000))
    )}.`
  }
  if (result.error) {
    return `Precheck failed: ${result.error}`
  }
  if (didAutomationPrecheckCrash(result)) {
    const exit = result.exitCode === null ? 'without an exit code' : `with code ${result.exitCode}`
    return `Precheck crashed ${exit}.`
  }
  return `Precheck exited with code ${result.exitCode ?? 'unknown'}.`
}

export type AutomationPrecheckSkipDetail = {
  exitCode: number | null
  stderrLine: string
}

/** A skipped precheck's exit code and last stderr line; null when stderr is empty so ordinary skips stay plain. */
export function getAutomationPrecheckSkipDetail(run: {
  status: string
  precheckResult?: { exitCode?: number | null; stderr: string } | null
}): AutomationPrecheckSkipDetail | null {
  if (
    (run.status !== 'skipped_precheck' && run.status !== 'precheck_failed') ||
    !run.precheckResult
  ) {
    return null
  }
  const lines = (run.precheckResult.stderr ?? '').split(/\r?\n/)
  const stderrLine = lines.findLast((line) => line.trim() !== '')?.trim()
  if (!stderrLine) {
    return null
  }
  return { exitCode: run.precheckResult.exitCode ?? null, stderrLine }
}

export function precheckStoppedStatus(result: AutomationPrecheckResult) {
  return result.timedOut || result.error || didAutomationPrecheckCrash(result)
    ? 'precheck_failed'
    : 'skipped_precheck'
}
