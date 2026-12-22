import { RuntimeClientError } from '../runtime/connection/types'

export function terminalSessionCommand(command: string | undefined, resume: string | undefined) {
  if (resume === undefined) {
    return command
  }
  if (command !== undefined) {
    throw new RuntimeClientError('invalid_argument', 'Choose either --command or --resume.')
  }
  const match = /^(claude|codex):([a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12})$/.exec(
    resume
  )
  if (!match) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Use --resume claude:<session-uuid> or --resume codex:<session-uuid>.'
    )
  }
  return match[1] === 'claude' ? `claude --resume ${match[2]}` : `codex resume ${match[2]}`
}
