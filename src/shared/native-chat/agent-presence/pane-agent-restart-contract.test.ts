import { describe, expect, it } from 'vitest'
import { paneHoldsRestartTerminal } from './pane-agent-restart-contract'
import {
  TerminalChatAgentState,
  TerminalRestartAgent
} from '../../rpc-contract/terminal/terminal-viewport-schemas-params'

const pane = (ptyId: string | null, live: boolean, restartPending = false) => ({
  ptyId,
  live,
  restartPending
})

describe('a restart reaches only the terminal it was meant for', () => {
  it('refuses a pane that moved on, and restarts one that did not', () => {
    const meant = { ptyId: 'pty-1' }
    expect(paneHoldsRestartTerminal(meant, pane('pty-1', true))).toBe(true)
    // The pane's own restart has no pty yet, or already has its new one.
    expect(paneHoldsRestartTerminal(meant, pane(null, false, true))).toBe(false)
    expect(paneHoldsRestartTerminal(meant, pane('pty-2', true))).toBe(false)
    // The meant terminal ended meanwhile: nothing newer runs there.
    expect(paneHoldsRestartTerminal(meant, pane(null, false))).toBe(true)
  })

  it('restarts an ended pane only while it is still empty', () => {
    const ended = { ptyId: null }
    expect(paneHoldsRestartTerminal(ended, pane(null, false))).toBe(true)
    expect(paneHoldsRestartTerminal(ended, pane('pty-2', true))).toBe(false)
    expect(paneHoldsRestartTerminal(ended, pane(null, false, true))).toBe(false)
  })

  it('checks nothing for an older sender', () => {
    expect(paneHoldsRestartTerminal(undefined, pane('pty-2', true, true))).toBe(true)
  })
})

describe('TerminalRestartAgent and TerminalChatAgentState reject unsafe arguments', () => {
  it('rejects option-flag injection and control characters in sessionId and transcriptPath', () => {
    const base = {
      terminal: 'term_1',
      mode: 'resume' as const,
      agent: 'claude',
      sessionId: 'sess-123',
      transcriptPath: '/tmp/session.jsonl'
    }
    expect(TerminalRestartAgent.safeParse(base).success).toBe(true)
    for (const bad of [
      '--dangerously-skip-permissions',
      '-x',
      'id\nrm -rf /',
      'id\u0000x',
      '   '
    ]) {
      expect(TerminalRestartAgent.safeParse({ ...base, sessionId: bad }).success).toBe(false)
      expect(TerminalRestartAgent.safeParse({ ...base, transcriptPath: bad }).success).toBe(false)
      expect(TerminalChatAgentState.safeParse({ terminal: 'term_1', sessionId: bad }).success).toBe(
        false
      )
    }
  })
})
