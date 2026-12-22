import type { TerminalNoticeLifetime } from '@/components/terminal-pane/provider-notices/terminal-notice-lifetime'
import { captureWorktreeTerminalNoticeRemoval } from '../../../terminals/retirement/terminal-notice-removal'
import type { TerminalTabRetirementState } from '../../../terminals/retirement/terminal-tab-retirement'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  captureWorkspaceChatDraftKeys,
  deleteWorkspaceChatDraftOwners,
  type WorkspaceChatDraftKeys
} from './removed-worktree-chat-drafts'
import type { ArchivedWorktreeChatEntry } from '../../../../../../shared/archived-worktree-chats/archived-worktree-chat-types'
import type { RemoveWorktreeResult } from '../../../../../../shared/worktree/create-types'
import { isWorktreeRemovalReplyLost } from './host-worktree-removal-state'
import type { AppState } from '../../../types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { captureWorktreeNativeChatsForArchive } from '@/features/archived-worktree-chats/capture-worktree-native-chats'
import { withPersistedArchive } from '@/features/archived-worktree-chats/archived-worktree-chats-store'

/** What the teardown needs from the worktree's tab lists, which a listing refresh started during
 *  the removal round trip can drop before the teardown runs. */
export type WorktreeStateBeforeRemoval = {
  readonly terminalNotices: readonly TerminalNoticeLifetime[]
  readonly terminalPtyIds: readonly string[]
  readonly chatDraftKeys: WorkspaceChatDraftKeys
  readonly archivedNativeChats: readonly ArchivedWorktreeChatEntry[]
}

export function captureWorktreeStateBeforeRemoval(
  state: TerminalTabRetirementState & Pick<AppState, 'agentStatusByPaneKey'>,
  worktreeId: string,
  executionHostId: ExecutionHostId | undefined,
  worktree: Worktree | undefined,
  requireExplicitHost: boolean
): WorktreeStateBeforeRemoval {
  return {
    terminalNotices: captureWorktreeTerminalNoticeRemoval(state, worktreeId),
    terminalPtyIds: (state.tabsByWorktree[worktreeId] ?? []).flatMap(
      (tab) => state.ptyIdsByTabId[tab.id] ?? []
    ),
    chatDraftKeys: captureWorkspaceChatDraftKeys(state, [
      { workspaceId: worktreeId, executionHostId }
    ]),
    archivedNativeChats: captureWorktreeNativeChatsForArchive(
      state,
      worktree,
      executionHostId,
      Date.now(),
      requireExplicitHost
    )
  }
}

export function removeWithCapturedChats(
  before: WorktreeStateBeforeRemoval,
  assertCurrent: () => void,
  remove: () => Promise<RemoveWorktreeResult>
): Promise<RemoveWorktreeResult> {
  return withPersistedArchive(
    before.archivedNativeChats,
    assertCurrent,
    remove,
    (result) => !result?.replacementCheckoutAtPath,
    isWorktreeRemovalReplyLost
  )
}

export function retireWorktreeDraftOwners(before: WorktreeStateBeforeRemoval): void {
  deleteWorkspaceChatDraftOwners(before.chatDraftKeys)
}
