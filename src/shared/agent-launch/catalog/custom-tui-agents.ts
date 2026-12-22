import { hasControlByte } from '../../shell/launch/startup-command-submission'
import { createNonSecureContextUuid } from '../../identifiers/non-secure-context-uuid'
export type CustomTuiAgentId = `custom:${string}`
export type CustomTuiAgent = {
  id: CustomTuiAgentId
  label: string
  command: string
  detectCmd?: string
  newTabDefault?: true
  promptInjectionMode: 'stdin-after-start'
}
function readFirstCommandToken(command: string): string {
  const trimmed = command.trim()
  let token = ''
  let quote: '"' | "'" | null = null

  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index]
    if (!char) {
      continue
    }

    if (quote) {
      if (char === quote) {
        quote = null
      } else {
        token += char
      }
      continue
    }

    if (char === '"' || char === "'") {
      if (!token) {
        quote = char
        continue
      }
      token += char
      continue
    }

    if (/\s/.test(char)) {
      if (token) {
        break
      }
      continue
    }

    if (char === '\\' && /\s/.test(trimmed[index + 1] ?? '')) {
      token += trimmed[index + 1] ?? ''
      index += 1
      continue
    }

    token += char
  }

  return token
}

/** First whitespace-separated token of a command string, stripped of any path prefix.
 *  Used to derive a sensible default detect command / expected process name from a
 *  custom agent's launch command (e.g. `npx -y foo` -> `npx`, `/usr/bin/zsh -l` -> `zsh`). */
export function firstExecutableToken(command: string): string {
  const firstToken = readFirstCommandToken(command)
  if (!firstToken) {
    return ''
  }
  const withoutPath = firstToken.split(/[\\/]/).pop() ?? ''
  return withoutPath
}

export function generateCustomTuiAgentId(): CustomTuiAgentId {
  return `custom:${createNonSecureContextUuid()}`
}
export function normalizeCustomTuiAgents(value: unknown): CustomTuiAgent[] {
  if (!Array.isArray(value)) {
    return []
  }
  const ids = new Set<string>()
  const result: CustomTuiAgent[] = []
  for (const row of value.slice(0, 64)) {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !/^custom:[a-zA-Z0-9_-]{1,80}$/.test(row.id) ||
      ids.has(row.id) ||
      typeof row.label !== 'string' ||
      typeof row.command !== 'string' ||
      hasControlByte(row.command) ||
      hasControlByte(row.label)
    ) {
      continue
    }
    const label = row.label.trim()
    const command = row.command.trim()
    if (
      !label ||
      label.length > 80 ||
      !command ||
      command.length > 4096 ||
      !firstExecutableToken(command)
    ) {
      continue
    }
    ids.add(row.id)
    const detectCmd = typeof row.detectCmd === 'string' ? row.detectCmd.trim() : ''
    if (detectCmd && (!/^[a-zA-Z0-9._+-]{1,128}$/.test(detectCmd) || detectCmd.startsWith('-'))) {
      continue
    }
    result.push({
      id: row.id,
      label,
      command,
      promptInjectionMode: 'stdin-after-start',
      ...(detectCmd ? { detectCmd } : {}),
      ...(row.newTabDefault === true && !result.some((a) => a.newTabDefault)
        ? { newTabDefault: true as const }
        : {})
    })
  }
  return result
}

export function customNewTabDefault(agents: unknown): CustomTuiAgent | undefined {
  return normalizeCustomTuiAgents(agents).find((agent) => agent.newTabDefault)
}
