import React, { useState } from 'react'
import { useAppStoreFieldsWhen } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { Checkbox } from '@/components/ui/checkbox'
import type { Worktree } from '../../../../shared/worktree/types'
import { countArchivableNativeChatsForWorktrees } from './capture-worktree-native-chats'

export function useDeleteWorktreeArchiveChatsOption(
  isOpen: boolean,
  isMainWorktree: boolean,
  deleteTargets: readonly Pick<
    Worktree,
    'id' | 'repoId' | 'displayName' | 'branch' | 'path' | 'hostId'
  >[],
  disabled: boolean
): readonly [boolean, React.JSX.Element | null] {
  const t = useTranslate()
  const [archiveNativeChats, setArchiveNativeChats] = useState(true)
  const archivableCount = useAppStoreFieldsWhen(
    isOpen && !isMainWorktree && deleteTargets.length > 0,
    ['unifiedTabsByWorktree', 'agentStatusByPaneKey'],
    (state) => countArchivableNativeChatsForWorktrees(state, deleteTargets),
    0
  )

  const element =
    archivableCount > 0 ? (
      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs text-foreground select-none">
        <Checkbox
          checked={archiveNativeChats}
          disabled={disabled}
          onCheckedChange={(checked) => setArchiveNativeChats(checked === true)}
        />
        <span>
          {t(
            'archivedWorktreeChats.deleteDialog.keepCheckbox',
            'Keep {{count}} native chat(s) in project archive',
            { count: archivableCount }
          )}
        </span>
      </label>
    ) : null

  return [archiveNativeChats, element] as const
}
