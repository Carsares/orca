import { mirrorProjectCli } from './project-cli-mirror'
import { useSessionBookmarks } from './SessionBookmark'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
export function projectCliSessions(rows: readonly AiVaultSession[]) {
  return rows.filter(
    (row) => !row.structuredSession && !row.subagent && row.sessionId && row.messageCount > 0
  )
}
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
export function useProjectCli(
  sessions: readonly AiVaultSession[],
  searching: boolean,
  activeProjectKey: string | null,
  scope: string,
  handleScopeChange: (s: 'project') => void,
  refresh: Parameters<typeof mirrorProjectCli>[0]
) {
  const [cliProject, setCliProject] = useState<string | null>(null)
  const importing = scope === 'project' && !!activeProjectKey && cliProject === activeProjectKey
  const sourceSessions = useMemo(
    () => (importing ? projectCliSessions(sessions) : sessions),
    [sessions, importing]
  )
  const [liveProject, setLiveProject] = useState<string | null>(null)
  const live = importing && liveProject === activeProjectKey
  useEffect(() => (live ? mirrorProjectCli(refresh) : undefined), [live, refresh])
  const picker = activeProjectKey && (
    <div className="flex items-center justify-center gap-1">
      <Button
        size="xs"
        variant="ghost"
        aria-pressed={importing}
        onClick={() => {
          if (importing) {
            setCliProject(null)
            setLiveProject(null)
          } else {
            handleScopeChange('project')
            setCliProject(activeProjectKey)
          }
        }}
      >
        {importing ? 'Show all project sessions' : 'Import project CLI chats'}
      </Button>
      {importing ? (
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={live}
          onClick={() => setLiveProject(live ? null : activeProjectKey)}
        >
          {live ? 'Stop mirroring' : 'Mirror every 30s'}
        </Button>
      ) : null}
    </div>
  )
  const [bookmarksOnly, setBookmarksOnly] = useState(false)
  const listedSessions = useSessionBookmarks(sourceSessions, bookmarksOnly && !searching)
  return {
    listedSessions,
    picker,
    bookmarkProps: { bookmarksOnly, onToggleBookmarks: () => setBookmarksOnly((v) => !v) }
  }
}
