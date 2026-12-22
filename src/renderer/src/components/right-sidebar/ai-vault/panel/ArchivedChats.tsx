import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { chatArchiveKey, archivedChats } from '@/lib/agent-session/open/worktree-chat-archive'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { toast } from 'sonner'

export function ArchivedChats({ workspace }: { workspace: Worktree | null | undefined }) {
  if (!workspace) {
    return null
  }
  const archive = chatArchiveKey(workspace.id, workspace.hostId)
  return <ArchiveList key={archive} archive={archive} workspace={workspace} />
}
function ArchiveList({ archive, workspace }: { archive: string; workspace: Worktree }) {
  const [ids, setIds] = useState(() => archivedChats(archive))
  const [busy, setBusy] = useState(false)
  const target = ipcOrRuntimeTargetForHostId(workspace.hostId ?? LOCAL_EXECUTION_HOST_ID)
  if (!ids.length || !target) {
    return null
  }
  async function restore(sessionId: string) {
    if (!target || busy) {
      return
    }
    setBusy(true)
    try {
      const { openDesktopStructuredSession } =
        await import('@/lib/agent-session/open/activate-ai-vault-structured-session')
      const result = await openDesktopStructuredSession(
        { kind: 'history', structuredSession: { sessionId, workspaceId: workspace.id } },
        { target, allowPairedRedirect: false }
      )
      if (result.kind === 'opened') {
        const remaining = archivedChats(archive).filter((id) => id !== sessionId)
        localStorage.setItem(archive, JSON.stringify(remaining))
        setIds(remaining)
      }
    } catch {
      toast.error('Could not finish restoring the archived chat')
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="scrollbar-sleek max-h-48 overflow-auto px-3 text-xs">
      <summary className="cursor-pointer">Archived chat links ({ids.length})</summary>
      <p>Requires the original chat history on this host.</p>
      {ids.map((id) => (
        <Button key={id} variant="ghost" size="xs" disabled={busy} onClick={() => void restore(id)}>
          Restore {id.slice(-12)}
        </Button>
      ))}
    </details>
  )
}
