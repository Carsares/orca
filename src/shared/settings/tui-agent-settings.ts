import type { CustomTuiAgent } from '../agent-launch/catalog/custom-tui-agents'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
export type TuiAgentSettings = {
  /** New-workspace agent: null chooses first detected, blank launches no agent, otherwise select that TuiAgent. */
  defaultTuiAgent: TuiAgent | 'blank' | null
  /** Agents hidden from picker/auto-launch; detection stays a raw PATH snapshot. */
  disabledTuiAgents: TuiAgent[]
  customTuiAgents?: CustomTuiAgent[]
  /** Per-agent CLI command overrides. A missing key means use the catalog default binary name. */
  agentCmdOverrides: Partial<Record<TuiAgent, string>>
  /** Per-agent default CLI arguments appended after the binary/path and before prompts. */
  agentDefaultArgs?: Partial<Record<TuiAgent, string>>
  /** Per-agent launch environment defaults used when yolo mode is exposed as env. */
  agentDefaultEnv?: Partial<Record<TuiAgent, Record<string, string>>>
}
