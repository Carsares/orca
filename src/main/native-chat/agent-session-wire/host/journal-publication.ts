import type { AgentJournalCursor } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { JournalWriterCommit } from '../../agent-session-journal/journal-writer-changes'
import type { SqlAgentSessionJournal as AgentSessionJournal } from '../../agent-session-journal/journal-sql-store'

export type JournalPublication = {
  kind: 'commit' | 'reset' | 'operational' | 'detach' | 'end'
  source: object | null
  journal: AgentSessionJournal | null
  cursor?: AgentJournalCursor
  commit?: JournalWriterCommit
}
export type PublicationObserver = {
  next: (hint: JournalPublication) => void
  error: (error: unknown) => void
}
