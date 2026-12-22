import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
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
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const label = note === null ? 'Bookmark session' : 'Edit bookmark'
  function update(value: string | null) {
    if (save(session, value)) {
      setOpen(false)
    }
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(note ?? '')
        }
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          title={note || label}
          onClick={(e) => e.stopPropagation()}
        >
          <Bookmark className={note === null ? 'size-3.5' : 'size-3.5 fill-current'} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="space-y-2">
        <Textarea
          aria-label="Bookmark note"
          placeholder="Optional note"
          maxLength={4096}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          {note !== null ? (
            <Button variant="outline" size="sm" onClick={() => update(null)}>
              Remove bookmark
            </Button>
          ) : null}
          <Button size="sm" onClick={() => update(draft.trim())}>
            Save bookmark
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
function savedSession(s: AiVaultSession) {
  return bookmark(s) !== null
}
export function useSessionBookmarks(rows: readonly AiVaultSession[], active: boolean) {
  const [predicate, refresh] = useState(() => savedSession)
  useEffect(
    () =>
      active ? subscribe(() => refresh(() => (s: AiVaultSession) => savedSession(s))) : undefined,
    [active]
  )
  return useMemo(() => (active ? rows.filter(predicate) : rows), [rows, active, predicate])
}
