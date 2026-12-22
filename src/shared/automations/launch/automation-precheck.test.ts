import { describe, expect, it } from 'vitest'
import type { AutomationPrecheckResult } from '../history/automation-run'
import {
  getAutomationPrecheckSkipDetail,
  precheckStoppedStatus,
  didAutomationPrecheckCrash,
  createPrecheckUncaughtExceptionScanner,
  MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS
} from './automation-precheck'

function result(overrides: Partial<AutomationPrecheckResult>): AutomationPrecheckResult {
  return {
    command: 'python3 check.py',
    exitCode: 1,
    timedOut: false,
    durationMs: 120,
    stdout: '',
    stderr: '',
    stdoutTruncated: false,
    stderrTruncated: false,
    error: null,
    startedAt: 1_000,
    completedAt: 1_120,
    ...overrides
  }
}

const PYTHON_TRACEBACK =
  'Traceback (most recent call last):\r\n  File "<string>", line 1, in <module>\r\nZeroDivisionError: division by zero\r\n'
const NODE_UNCAUGHT =
  "/repo/check.js:1\nthrow new Error('boom')\n^\n\nError: boom\n    at Object.<anonymous> (/repo/check.js:1:7)\n\nNode.js v22.12.0\n"

describe('didAutomationPrecheckCrash', () => {
  it('fails a precheck that crashed instead of choosing to skip', () => {
    expect(didAutomationPrecheckCrash(result({ stderr: PYTHON_TRACEBACK }))).toBe(true)
    expect(didAutomationPrecheckCrash(result({ stderr: NODE_UNCAUGHT }))).toBe(true)
    expect(
      didAutomationPrecheckCrash(result({ exitCode: 127, stderr: 'sh: 1: python3: not found' }))
    ).toBe(true)
    expect(didAutomationPrecheckCrash(result({ exitCode: null }))).toBe(true)
  })

  it('keeps a deliberate non-zero exit, a timeout and a launch error as skips', () => {
    expect(didAutomationPrecheckCrash(result({ stderr: 'No open pull requests.\n' }))).toBe(false)
    expect(didAutomationPrecheckCrash(result({ exitCode: 2 }))).toBe(false)
    expect(
      didAutomationPrecheckCrash(result({ exitCode: null, timedOut: true, stderr: NODE_UNCAUGHT }))
    ).toBe(false)
    expect(
      didAutomationPrecheckCrash(result({ exitCode: null, error: 'SSH target is not connected.' }))
    ).toBe(false)
  })
})

describe('createPrecheckUncaughtExceptionScanner', () => {
  it('keeps a crash whose traceback header the kept stderr tail cut', () => {
    const stderr = `${PYTHON_TRACEBACK.slice(0, 40)}ValueError: ${'a'.repeat(5000)}\n`
    const scanner = createPrecheckUncaughtExceptionScanner()
    // The header arrives split across chunks, as a pipe may deliver it.
    for (let at = 0; at < stderr.length; at += 7) {
      scanner.write(stderr.slice(at, at + 7))
    }
    const tail = stderr.slice(-MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS)
    expect(didAutomationPrecheckCrash(result({ stderr: tail, stderrTruncated: true }))).toBe(false)
    expect(scanner.seen()).toBe(true)
    expect(
      didAutomationPrecheckCrash(
        result({ stderr: tail, stderrTruncated: true, uncaughtException: true })
      )
    ).toBe(true)

    const quiet = createPrecheckUncaughtExceptionScanner()
    quiet.write(`No open pull requests.\n${'x'.repeat(5000)}`)
    expect(quiet.seen()).toBe(false)
  })
})

function skipped(stderr: string, exitCode: number | null = 1) {
  return { status: 'skipped_precheck', precheckResult: { exitCode, stderr } }
}

describe('getAutomationPrecheckSkipDetail', () => {
  it('adds nothing for an ordinary skip with empty stderr', () => {
    expect(getAutomationPrecheckSkipDetail(skipped(''))).toBeNull()
    expect(getAutomationPrecheckSkipDetail(skipped(' \n\r\n'))).toBeNull()
  })

  it('shows the exit code and only the last stderr line, ignoring a trailing newline', () => {
    expect(
      getAutomationPrecheckSkipDetail(
        skipped('Traceback (most recent call last):\r\n  File "x.py"\nValueError: bad\n', 1)
      )
    ).toEqual({ exitCode: 1, stderrLine: 'ValueError: bad' })
  })

  it('keeps an unknown exit code as null', () => {
    expect(getAutomationPrecheckSkipDetail(skipped('killed', null))).toEqual({
      exitCode: null,
      stderrLine: 'killed'
    })
  })

  it('adds nothing for other statuses or a missing result', () => {
    expect(
      getAutomationPrecheckSkipDetail({ ...skipped('warning'), status: 'completed' })
    ).toBeNull()
    expect(
      getAutomationPrecheckSkipDetail({ status: 'skipped_precheck', precheckResult: null })
    ).toBeNull()
  })
})
it('keeps deliberate nonzero exits separate from failed checks', () => {
  expect(precheckStoppedStatus(result({ exitCode: 2 }))).toBe('skipped_precheck')
  for (const failure of [
    { exitCode: 127 },
    { timedOut: true },
    { error: 'offline' },
    { uncaughtException: true as const }
  ]) {
    expect(precheckStoppedStatus(result(failure))).toBe('precheck_failed')
  }
})
