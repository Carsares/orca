import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
export const HOME_ID = 'pip-home'
export const BOT_ID = 'bot-pip'
export const SOUL_V1 = '# Pip\n\nKeep status updates to three lines.\n'
export const SOUL_V2 = '# Pip\n\nInclude the deploy SHA in every update.\n'
export const MEMORY_V1 = '- 2026-11-01 canary runs on Tuesdays\n'
export const RECENT_DIGEST = {
  text: '[Orca: your other chats active in the last 48 h]\nchat-tango  "Release check"',
  key: 'digest-v1'
}
export const sentText = (message: AgentJournalMessageItem): string =>
  message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('\n')
export const textMsg = (
  text: string,
  extra: Partial<AgentJournalMessageItem> = {}
): AgentJournalMessageItem => ({
  kind: 'message',
  role: 'user',
  blocks: [{ type: 'text', text }],
  ...extra
})

import type { createBotTurnContext } from './bot-turn-context'
export type WiredChatOptions = {
  soul?: string
  firstRun?: boolean
  legacyNoKeys?: boolean
  onStoppedRequest?: () => void
  lists?: Parameters<typeof createBotTurnContext>[6]
  nativeMemoryOn?: boolean
  turnEndWaitMs?: number
  beforeTurnEndRead?: (turnId: string) => Promise<void>
}
export type WiredBotState = {
  id: string
  name: string
  agent: 'claude'
  folderWorkspaceId: string
  chatSessionId: string
  firstRun?: true
  nativeMemory?: { on: boolean }
}
