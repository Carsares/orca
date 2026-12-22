import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../sqlite/sync-database'
import { JOURNAL_DOMAIN_SCHEMA_001 } from '../native-chat/agent-session-journal/database/journal-domain-schema-001'
import { ensureJournalTextTailTable } from '../native-chat/agent-session-journal/database/journal-text-tail-schema'
import { handleForeignSqliteReaderRequest } from '../foreign-sqlite-readers/foreign-sqlite-reader-dispatch'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { ArchivedWorktreeChatEntry } from '../../shared/archived-worktree-chats/archived-worktree-chat-types'
import {
  getArchivedWorktreeChatsFilePath,
  loadArchivedWorktreeChatsFromDisk,
  saveArchivedWorktreeChatsToDisk
} from './archived-worktree-chats-storage'

const tempDirs: string[] = []

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('archived-worktree-chats-storage', () => {
  it('returns an empty snapshot when the file does not exist', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-archived-chats-'))
    tempDirs.push(dir)
    const filePath = getArchivedWorktreeChatsFilePath(dir)

    expect(await loadArchivedWorktreeChatsFromDisk(filePath)).toEqual({
      version: 1,
      entries: []
    })
  })

  it.each([
    '{broken',
    '{"entries":[]}',
    '{"version":"1","entries":[]}',
    '{"version":2,"entries":[]}',
    '{"version":1,"entries":{}}',
    '{"version":1,"entries":[null]}'
  ])('preserves unreadable snapshots on load and save: %s', async (raw) => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-archive-invalid-'))
    tempDirs.push(dir)
    const path = getArchivedWorktreeChatsFilePath(dir)
    await writeFile(path, raw)
    await expect(loadArchivedWorktreeChatsFromDisk(path)).rejects.toThrow()
    await expect(saveArchivedWorktreeChatsToDisk(path, [])).rejects.toThrow()
    expect(await readFile(path, 'utf8')).toBe(raw)
  })

  it('propagates filesystem read errors', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-archive-read-'))
    tempDirs.push(dir)
    await expect(loadArchivedWorktreeChatsFromDisk(dir)).rejects.toMatchObject({ code: 'EISDIR' })
    await expect(saveArchivedWorktreeChatsToDisk(dir, [])).rejects.toThrow()
  })

  it('atomically persists and reloads archived entries across restarts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-archived-chats-'))
    tempDirs.push(dir)
    const filePath = getArchivedWorktreeChatsFilePath(dir)

    const originPath = join(dir, 'checkout')
    await mkdir(originPath)
    const entry: ArchivedWorktreeChatEntry = {
      id: 'local:claude:sess-42',
      repoId: 'repo-alpha',
      executionHostId: LOCAL_EXECUTION_HOST_ID,
      agent: 'claude',
      providerSessionId: 'sess-42',
      orcaJournalSessionId: 'orca-42',
      transcriptFilePath: '/tmp/sess-42.jsonl',
      title: 'Implement archive storage',
      originWorktreeName: 'archive-wt',
      originBranch: 'feat/archive',
      originPath,
      archivedAt: 1_710_000_000_000,
      lastActivityAt: 1_709_999_000_000
    }

    await saveArchivedWorktreeChatsToDisk(filePath, [entry])
    await rm(originPath, { recursive: true })
    const reloaded = await loadArchivedWorktreeChatsFromDisk(filePath)

    expect(reloaded.version).toBe(1)
    expect(reloaded.entries).toEqual([entry])
  })
})

it('reads a completed reply from the profile journal after the checkout is deleted', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-archive-journal-'))
  tempDirs.push(root)
  const checkout = join(root, 'checkout')
  await mkdir(checkout)
  const dbPath = join(root, 'agent-session-domain.db')
  const db = new Database(dbPath)
  try {
    db.exec(JOURNAL_DOMAIN_SCHEMA_001)
    ensureJournalTextTailTable(db)
    db.prepare(
      "INSERT INTO journal_chat_state(session_id, workspace_id, epoch) VALUES ('chat', ?, 'epoch')"
    ).run(checkout)
    db.prepare(`INSERT INTO journal_items(
      session_id,epoch,item_id,ordinal,revision,sequence,sequence_index,owner_fence,kind,message_role,payload_json
    ) VALUES ('chat','epoch','reply',1,1,1,0,1,'message','assistant',?)`).run(
      JSON.stringify({
        itemId: 'reply',
        revision: 1,
        body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'saved' }] }
      })
    )
    db.exec(`INSERT INTO journal_text_tail(session_id, epoch, item_id, seq, text, saved_chars, folded_chars, saved_hash, skeleton)
      VALUES ('chat','epoch','reply',2,' reply',11,5,'','')`)
  } finally {
    db.close()
  }
  await rm(checkout, { recursive: true })
  expect(
    await handleForeignSqliteReaderRequest({
      kind: 'archivedWorktreeJournal',
      id: 1,
      dbPath,
      orcaSessionId: 'chat',
      limit: 10
    })
  ).toEqual({
    id: 1,
    ok: true,
    value: {
      found: true,
      hasMore: false,
      messages: [{ id: 'reply', role: 'assistant', text: 'saved reply' }]
    }
  })
})
