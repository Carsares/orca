import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  loadArchivedWorktreeChatsFromDisk,
  saveArchivedWorktreeChatsToDisk
} from '../../../../main/archived-worktree-chats/archived-worktree-chats-storage'
import type { ArchivedWorktreeChatEntry } from '../../../../shared/archived-worktree-chats/archived-worktree-chat-types'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { removeWithCapturedChats } from '@/store/slices/worktrees/teardown/worktree-state-before-removal'
import { useArchivedWorktreeChatsStore } from './archived-worktree-chats-store'
import { captureWorktreeNativeChatsForArchive } from './capture-worktree-native-chats'

let root: string
let path: string
let checkout: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-before-removal-'))
  path = join(root, 'archive.json')
  checkout = join(root, 'checkout')
  await mkdir(checkout)
  vi.stubGlobal('window', {
    api: {
      archivedWorktreeChats: {
        load: () => loadArchivedWorktreeChatsFromDisk(path),
        save: (entries: readonly ArchivedWorktreeChatEntry[]) =>
          saveArchivedWorktreeChatsToDisk(path, entries)
      }
    }
  })
})

afterEach(async () => {
  vi.unstubAllGlobals()
  useArchivedWorktreeChatsStore.getState().resetForTests()
  await rm(root, { recursive: true })
})

function capture(hostId: 'local' | 'ssh:remote' = 'ssh:remote') {
  const worktree = {
    id: 'repo::checkout',
    repoId: 'repo',
    hostId,
    path: checkout,
    branch: 'feature',
    displayName: 'Feature'
  }
  const tabs: Tab[] = (['local', undefined, 'ssh:remote', 'ssh:other'] as const).map(
    (executionHostId, index) => ({
      executionHostId,
      id: String(index),
      entityId: `chat-${index}`,
      groupId: 'group',
      worktreeId: worktree.id,
      contentType: 'agent-session',
      agentSessionAgent: 'claude',
      generatedLabel: 'Chat',
      label: 'Chat',
      customLabel: null,
      color: null,
      sortOrder: index,
      createdAt: 1
    })
  )
  return {
    archivedNativeChats: captureWorktreeNativeChatsForArchive(
      {
        unifiedTabsByWorktree: { [worktree.id]: tabs },
        agentStatusByPaneKey: acceptedAgentStatuses()
      },
      worktree,
      worktree.hostId,
      100
    ),
    terminalNotices: [],
    terminalPtyIds: [],
    chatDraftKeys: { owners: [], conversations: [], terminalTabIds: [] }
  }
}

async function removeCheckout() {
  await rmdir(checkout)
  return {}
}

it('does not claim unqualified tabs when local and remote hosts share an ID', () => {
  expect(capture('local').archivedNativeChats.map((entry) => entry.id)).toEqual([
    'local:claude:chat-0'
  ])
})

it('persists only the confirmed host before deleting the checkout', async () => {
  await removeWithCapturedChats(
    capture(),
    () => undefined,
    async () => {
      const { entries } = await loadArchivedWorktreeChatsFromDisk(path)
      expect(entries.map((entry) => entry.id)).toEqual(['ssh:remote:claude:chat-2'])
      return removeCheckout()
    }
  )
  await expect(stat(checkout)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('blocks deletion when a hydrated archive becomes unreadable and permits retry after repair', async () => {
  await useArchivedWorktreeChatsStore.getState().hydrate()
  await writeFile(path, '{bad')
  await expect(
    removeWithCapturedChats(capture(), () => undefined, removeCheckout)
  ).rejects.toThrow()
  expect((await stat(checkout)).isDirectory()).toBe(true)
  expect(await readFile(path, 'utf8')).toBe('{bad')
  await writeFile(path, '{"version":1,"entries":[]}')
  await removeWithCapturedChats(capture(), () => undefined, removeCheckout)
  expect((await loadArchivedWorktreeChatsFromDisk(path)).entries).toHaveLength(1)
})

it('restores the prior record when admission is revoked during persistence', async () => {
  const before = capture()
  const old = { ...before.archivedNativeChats[0], title: 'Earlier', archivedAt: 10 }
  await saveArchivedWorktreeChatsToDisk(path, [old])
  const assertCurrent = () => {
    if (JSON.parse(readFileSync(path, 'utf8')).entries[0].archivedAt === 100) {
      throw new Error('cancelled')
    }
  }
  await expect(removeWithCapturedChats(before, assertCurrent, removeCheckout)).rejects.toThrow(
    'cancelled'
  )
  expect((await stat(checkout)).isDirectory()).toBe(true)
  expect((await loadArchivedWorktreeChatsFromDisk(path)).entries).toEqual([old])
})

it('rolls back when the host keeps a replacement checkout', async () => {
  await removeWithCapturedChats(
    capture(),
    () => undefined,
    async () => ({ replacementCheckoutAtPath: true as const })
  )
  expect((await loadArchivedWorktreeChatsFromDisk(path)).entries).toEqual([])
})
