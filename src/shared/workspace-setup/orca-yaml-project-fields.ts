import type {
  OrcaDefaultTabTemplate,
  OrcaQuickCommandTemplate,
  OrcaProjectCommand
} from './orca-yaml-hook-types'
import type { ProjectSecretDeclaration, ProjectSecretStage } from '../project/project-config-types'
import {
  isOrcaYamlFieldWithinLimit,
  MAX_ORCA_YAML_COLLECTION_ENTRIES
} from './orca-yaml-file-limit'

const MAX_SECRET_DECLARATIONS = 100
const SECRET_ENV_NAME_RE = /^[A-Z_][A-Z0-9_]{0,127}$/
const DEFAULT_TAB_COLOR_RE = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: value is verified as a non-null, non-array object
  return value as Record<string, unknown>
}

function asTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string' || !isOrcaYamlFieldWithinLimit(value)) {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed || undefined
}

export function normalizeDefaultTabs(value: unknown): OrcaDefaultTabTemplate[] {
  if (!Array.isArray(value) || value.length > MAX_ORCA_YAML_COLLECTION_ENTRIES) {
    return []
  }
  return value
    .map((entry) => {
      const record = asRecord(entry)
      if (!record) {
        return null
      }
      const title = asTrimmedString(record.title)
      const command = asTrimmedString(record.command)
      const color = asTrimmedString(record.color)
      const normalizedColor = color && DEFAULT_TAB_COLOR_RE.test(color) ? color : undefined
      if (!title && !command && !normalizedColor) {
        return null
      }
      return {
        ...(title ? { title } : {}),
        ...(normalizedColor ? { color: normalizedColor } : {}),
        ...(command ? { command } : {})
      }
    })
    .filter((entry): entry is OrcaDefaultTabTemplate => entry !== null)
}

export function normalizeProjectCommands(value: unknown): OrcaProjectCommand[] {
  if (!Array.isArray(value) || value.length > MAX_ORCA_YAML_COLLECTION_ENTRIES) {
    return []
  }
  const seenNames = new Set<string>()
  const commands: OrcaProjectCommand[] = []
  for (const entry of value) {
    const record = asRecord(entry)
    if (!record) {
      continue
    }
    const name = asTrimmedString(record.name)
    const command = asTrimmedString(record.command)
    if (!name || !command || seenNames.has(name)) {
      continue
    }
    seenNames.add(name)
    const description = asTrimmedString(record.description)
    const icon = asTrimmedString(record.icon)
    const port =
      typeof record.port === 'number' &&
      Number.isInteger(record.port) &&
      record.port >= 1 &&
      record.port <= 65535
        ? record.port
        : undefined
    commands.push({
      name,
      command,
      ...(description ? { description } : {}),
      ...(port !== undefined ? { port } : {}),
      ...(icon ? { icon } : {})
    })
  }
  return commands
}

/** Parse names-only secret declarations from orca.yaml; raw values and vault references are ignored by design. */
export function normalizeSecretDeclarations(value: unknown): ProjectSecretDeclaration[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const declarations: ProjectSecretDeclaration[] = []
  for (const entry of value.slice(0, MAX_SECRET_DECLARATIONS)) {
    if (typeof entry === 'string') {
      const name = asTrimmedString(entry)
      if (name && SECRET_ENV_NAME_RE.test(name) && !seen.has(name)) {
        seen.add(name)
        declarations.push({ name })
      }
      continue
    }
    const record = asRecord(entry)
    if (!record) {
      continue
    }
    const name = asTrimmedString(record.name)
    if (!name || !SECRET_ENV_NAME_RE.test(name) || seen.has(name)) {
      continue
    }
    seen.add(name)
    const description = asTrimmedString(record.description)
    const required = typeof record.required === 'boolean' ? record.required : undefined
    const rawStage = asTrimmedString(record.stage)
    const stage: ProjectSecretStage | undefined =
      rawStage === 'build' || rawStage === 'runtime' || rawStage === 'both' ? rawStage : undefined
    declarations.push({
      name,
      ...(description ? { description } : {}),
      ...(required !== undefined ? { required } : {}),
      ...(stage ? { stage } : {})
    })
  }
  return declarations
}
export function normalizeQuickCommands(value: unknown): OrcaQuickCommandTemplate[] {
  if (!Array.isArray(value)) {
    return []
  }

  const commands: OrcaQuickCommandTemplate[] = []
  for (const entry of value.slice(0, MAX_ORCA_YAML_COLLECTION_ENTRIES)) {
    // Why: orca.yaml is repo-authored input; the cap must bound normalization
    // work and allocations, not merely truncate an already-built list.
    if (commands.length >= 40) {
      break
    }
    const record = asRecord(entry)
    if (!record) {
      continue
    }
    const label = asTrimmedString(record.label)
    if (!label) {
      continue
    }
    if (record.action === 'agent-prompt') {
      const agent = asTrimmedString(record.agent)
      const prompt = typeof record.prompt === 'string' ? record.prompt.trimEnd() : ''
      if (agent && prompt.trim()) {
        commands.push({ action: 'agent-prompt', label, agent, prompt })
      }
      continue
    }
    const rawCommand = typeof record.command === 'string' ? record.command : ''
    // Why: insert-only commands may end with an intentional cursor space, so
    // strip only block-scalar newlines for them instead of a full trimEnd.
    const command =
      record.appendEnter === false ? rawCommand.replace(/[\r\n]+$/, '') : rawCommand.trimEnd()
    if (!command.trim()) {
      continue
    }
    commands.push({
      action: 'terminal-command',
      label,
      command,
      ...(record.appendEnter === false ? { appendEnter: false } : {})
    })
  }
  return commands
}
