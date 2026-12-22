import type React from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import type { AiVaultSessionGroup } from '../../../../../../shared/ai-vault/session-display/ai-vault-session-filters'
export function VaultGroupHeader({
  group,
  collapsed,
  onToggle
}: {
  group: AiVaultSessionGroup
  collapsed: boolean
  onToggle: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="flex h-8 w-full items-center gap-2 border-b border-sidebar-border bg-sidebar-accent/60 px-3 text-left text-xs font-semibold text-foreground transition-colors hover:bg-sidebar-accent"
      onClick={onToggle}
      aria-expanded={!collapsed}
    >
      <span className="min-w-0 flex-1 truncate">{group.label}</span>
      <span className="rounded-md border border-sidebar-border bg-background px-2 py-0.5 text-[11px] font-semibold tabular-nums leading-none text-foreground shadow-xs">
        {group.sessions.length}
      </span>
      <ChevronRight
        className={cn(
          'size-3.5 shrink-0 text-foreground/80 transition-transform',
          !collapsed && 'rotate-90'
        )}
      />
    </button>
  )
}
