import { MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS } from '../../../shared/automations/launch/automation-precheck'
import { sliceTailAtCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'
import type { createOutputSink } from '@orca/process-host/bounded-output-sink'
import { decodeShellOutputTail } from '../../windows/windows-shell-output-decoding'
import { createPrecheckUncaughtExceptionScanner } from '../../../shared/automations/launch/automation-precheck'

/** Feeds stderr to its bounded sink and scans all of it for an uncaught-exception line. */
export function watchPrecheckStderr(sink: { write: (chunk: Buffer) => void }): {
  write: (chunk: Buffer) => void
  seen: () => boolean
} {
  const scanner = createPrecheckUncaughtExceptionScanner()
  return {
    write: (chunk) => {
      sink.write(chunk)
      // Latin-1 maps each byte to one character, enough for the ASCII lines the scanner looks for.
      scanner.write(chunk.toString('latin1'))
    },
    seen: scanner.seen
  }
}

export type TailBuffer = {
  content: string
  truncated: boolean
}

function appendTail(buffer: TailBuffer, chunk: string): TailBuffer {
  const content = `${buffer.content}${chunk}`
  if (content.length <= MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS) {
    return { ...buffer, content }
  }
  return {
    content: sliceTailAtCodeUnitLimit(content, MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS),
    truncated: true
  }
}

// Four bytes per character keeps enough raw output to fill the character cap after decoding.
export const MAX_PRECHECK_OUTPUT_BYTES = MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS * 4

// Decode once at the end so characters split across chunks survive and cmd.exe messages can use its code page.
export function decodeByteTail(
  sink: ReturnType<typeof createOutputSink>,
  decode: (bytes: Buffer) => string
): TailBuffer {
  const truncated = sink.truncated()
  return appendTail(
    { content: '', truncated },
    decodeShellOutputTail(sink.buffer(), truncated, decode)
  )
}
