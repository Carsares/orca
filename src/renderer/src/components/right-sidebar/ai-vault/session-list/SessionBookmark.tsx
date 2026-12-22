import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Bookmark } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'

const change = 'orca-session-bookmark-change'
function subscribe(refresh: () => void) {
  window.addEventListener(change, refresh)
  window.addEventListener('storage', refresh)
  return () => {
    window.removeEventListener(change, refresh)
    window.removeEventListener('storage', refresh)
  }
}
function key(s: AiVaultSession) {
  return `orca.session.bookmark.v1.${JSON.stringify([s.executionHostId, s.agent, s.id])}`
}
export function bookmark(s: AiVaultSession) {
  try {
    return localStorage.getItem(key(s))
  } catch {
    return null
  }
}
function save(s: AiVaultSession, note: string | null) {
  try {
    if (note === null) {
      localStorage.removeItem(key(s))
    } else {
      localStorage.setItem(key(s), note)
    }
    window.dispatchEvent(new Event(change))
    return true
  } catch {
    toast.error('Could not save session bookmarks on this device')
    return false
  }
}
export function SessionBookmark({ session }: { session: AiVaultSession }) {
  const note = useSyncExternalStore(subscribe, () => bookmark(session))
  const label = note === null ? 'Bookmark session' : 'Remove bookmark'
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      aria-pressed={note !== null}
      onClick={(e) => {
        e.stopPropagation()
        save(session, note === null ? '' : null)
      }}
    >
      <Bookmark className={note === null ? 'size-3.5' : 'size-3.5 fill-current'} />
    </Button>
  )
}

export function useSessionBookmarks(rows: readonly AiVaultSession[], active: boolean) {
  const [version, refresh] = useState(0)
  useEffect(() => (active ? subscribe(() => refresh((v) => v + 1)) : undefined), [active])
  return useMemo(
    () => (active ? rows.filter((s) => bookmark(s) !== null) : rows),
    [rows, active, version]
  )
}
