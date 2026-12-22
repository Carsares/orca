import { useSessionBookmarks } from './SessionBookmark'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
export function projectCliSessions(rows: readonly AiVaultSession[]) {
  return rows.filter(
    (row) => !row.structuredSession && !row.subagent && row.sessionId && row.messageCount > 0
  )
}
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
export function useProjectCli(
  sessions: readonly AiVaultSession[],
  searching: boolean,
  activeProjectKey: string | null,
  scope: string,
  handleScopeChange: (s: 'project') => void
) {
  const [cliProject, setCliProject] = useState<string | null>(null)
  const importing = scope === 'project' && !!activeProjectKey && cliProject === activeProjectKey
  const sourceSessions = useMemo(
    () => (importing ? projectCliSessions(sessions) : sessions),
    [sessions, importing]
  )
  const picker = activeProjectKey && (
    <Button
      size="xs"
      variant="ghost"
      aria-pressed={importing}
      onClick={() => {
        if (importing) {
          setCliProject(null)
        } else {
          handleScopeChange('project')
          setCliProject(activeProjectKey)
        }
      }}
    >
      {importing ? 'Show all project sessions' : 'Import project CLI chats'}
    </Button>
  )
  const [bookmarksOnly, setBookmarksOnly] = useState(false)
  const listedSessions = useSessionBookmarks(sourceSessions, bookmarksOnly && !searching)
  return {
    listedSessions,
    picker,
    bookmarkProps: { bookmarksOnly, onToggleBookmarks: () => setBookmarksOnly((v) => !v) }
  }
}
