import { ForeignSqliteReaderLane } from './foreign-sqlite-reader-lane'
import {
  archivedWorktreeJournalReadFailure,
  parseArchivedWorktreeJournalReadResult,
  type ArchivedWorktreeJournalReadArgs,
  type ArchivedWorktreeJournalReadResult
} from './archived-worktree-journal-result'
export function createArchiveLane(
  settings: ReturnType<typeof ForeignSqliteReaderLane.settingsFactory>
) {
  const lane = new ForeignSqliteReaderLane(
    'archivedWorktreeJournal',
    parseArchivedWorktreeJournalReadResult,
    archivedWorktreeJournalReadFailure,
    settings('archivedWorktreeJournal')
  )
  return {
    dispose: () => lane.dispose(),
    readArchivedWorktreeJournal(
      args: ArchivedWorktreeJournalReadArgs
    ): Promise<ArchivedWorktreeJournalReadResult> {
      const key = JSON.stringify([args.dbPath, args.orcaSessionId, args.limit])
      return lane.read(key, (id) => ({
        id,
        kind: 'archivedWorktreeJournal',
        ...args
      }))
    }
  }
}
