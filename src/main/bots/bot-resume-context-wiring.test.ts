// End-to-end bot turn context persistence across idle eviction, compaction, Orca restart, and firstRun.

import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../shared/agent-session/journal/agent-session-journal-types'

import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'

import {
  HOST_TEST_SESSION as SESSION,
  HOST_TEST_THREAD as THREAD
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'

import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'

import { agentSessionFailureFact } from '../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../shared/agent-session/failures/agent-session-failure-words'

import { BOT_CREATED_KICKOFF } from '../../shared/bot-created-kickoff'
import { starterSoul } from '../../shared/bot-soul'
import { deliver } from './bot-chat-delivery'

import { BOT_APPEND_FIRST_RUN_RULES, BOT_FIRST_RUN_RULES } from './bot-preamble'

import type { BotTurnLists } from './bot-turn-lists'
import {
  HOME_ID,
  BOT_ID,
  MEMORY_V1,
  SOUL_V1,
  SOUL_V2,
  RECENT_DIGEST,
  textMsg
} from './bot-resume-context-data.test-fixture'
import { rig, setupWiredBotChat, disposeRig } from './bot-resume-context-wiring.test-fixture'
afterEach(disposeRig)
// Provider dispatch can complete before the host persists its context receipt.
export function waitForContextReceipt() {
  return eventually(() =>
    expect(rig!.store.getRecord(SESSION)?.botContextKeys).toMatchObject({
      soul: expect.any(String),
      memory: expect.any(String),
      recentChats: expect.any(String)
    })
  )
}
it('keeps the digest across idle eviction, refreshes just the digest on restart and all files after compaction', async () => {
  const chat = await setupWiredBotChat()

  // Turn 1 (fresh start): launch preamble carried SOUL.md and MEMORY.md; turn carries digest once.
  const first = await chat.sendAndComplete(textMsg('Check the build'))
  expect(first).not.toContain('Your SOUL.md was updated')
  expect(first).toContain(RECENT_DIGEST.text)
  await waitForContextReceipt()

  // Resume after idle eviction with unchanged files: sends nothing extra.
  await chat.idleEvict()
  const afterIdle = await chat.sendAndComplete(textMsg('Any blockers?'))
  expect(afterIdle).toBe('Any blockers?')

  // Edit SOUL.md while stopped: sends updated SOUL.md once, then nothing on the next turn.
  await chat.idleEvict()
  await chat.writeSoul(SOUL_V2)
  const afterEdit = await chat.sendAndComplete(textMsg('Ship it'))
  expect(afterEdit).toContain('Your SOUL.md was updated')
  expect(afterEdit).toContain(SOUL_V2.trim())
  expect(afterEdit).not.toContain(RECENT_DIGEST.text)
  expect(await chat.sendAndComplete(textMsg('Next question'))).toBe('Next question')

  // Compaction through the real event sink clears memory + persisted keys -> next turn re-sends.
  await chat.emitCompaction()
  await eventually(() => expect(rig!.store.getRecord(SESSION)?.botContextKeys).toBeUndefined())
  const afterCompact = await chat.sendAndComplete(textMsg('Post-compaction check'))
  expect(afterCompact).toContain('Your SOUL.md was updated')
  expect(afterCompact).toContain(SOUL_V2.trim())
  expect(afterCompact).toContain('Your MEMORY.md changed')
  expect(afterCompact).toContain(RECENT_DIGEST.text)
  expect(await chat.sendAndComplete(textMsg('Steady state'))).toBe('Steady state')

  await chat.restartOrca()
  const resumed = await chat.sendAndComplete(textMsg('After restart'))
  expect(resumed).toContain(RECENT_DIGEST.text)
  expect(resumed).not.toContain('Your SOUL.md was updated')
  expect(resumed).not.toContain('Your MEMORY.md changed')
  expect(await chat.sendAndComplete(textMsg('Again'))).toBe('Again')
})

it('treats legacy sessions saved without botContextKeys as unknown and sends once without crashing', async () => {
  const chat = await setupWiredBotChat({ legacyNoKeys: true })
  await chat.sendAndComplete(textMsg('Initial turn'))
  await waitForContextReceipt()
  await chat.restartOrca()

  const resumed = await chat.sendAndComplete(textMsg('Legacy resume'))
  expect(resumed).toContain('Your SOUL.md was updated')
  expect(resumed).toContain(SOUL_V1.trim())
  expect(await chat.sendAndComplete(textMsg('Following turn'))).toBe('Following turn')
})

it('delivers first-run rules via launchUpdate for kickoff, takeover, card-answer, and attachments while skipping mail, automation, and connector turns', async () => {
  const chat = await setupWiredBotChat({ soul: SOUL_V1, firstRun: true })

  // Real deliver(..., 'bot-created') omits personsMessage and routes through launchUpdate.
  const kickoff = await chat.deliverAndComplete(BOT_CREATED_KICKOFF, 'bot-created')
  expect(chat.launchUpdateOrigins).toEqual(['bot-created'])
  expect(chat.planOrigins).toEqual([])
  expect(kickoff).toContain('## First run')
  expect(kickoff.startsWith(BOT_APPEND_FIRST_RUN_RULES)).toBe(true)
  expect(kickoff).not.toContain(BOT_FIRST_RUN_RULES)
  expect(chat.bot().firstRun).toBe(true)

  // Worker mail through launchUpdate does not prepend first-run notice, and clears firstRun.
  const mail = await chat.sendAndComplete(
    textMsg('Worker completed check', {
      from: { kind: 'agent', senders: [], orchestration: null }
    }),
    { internal: true }
  )
  expect(mail).not.toContain('## First run')
  await eventually(() => expect(chat.bot().firstRun).toBeUndefined())

  // Workspace takeover first turn routes through launchUpdate and carries first-run rules.
  await disposeRig()
  const takeover = await setupWiredBotChat({ soul: starterSoul('Pip'), firstRun: true })
  const tookOverTurn = await takeover.deliverAndComplete('Orca handed you workspace ws-alpha.', {
    kind: 'took-over',
    tookOver: { workspace: 'ws-alpha', goal: 'Check CI', home: true }
  })
  expect(takeover.launchUpdateOrigins).toEqual(['took-over'])
  expect(takeover.planOrigins).toEqual([])
  expect(tookOverTurn).toContain('## First run')
  expect(tookOverTurn).toContain(BOT_FIRST_RUN_RULES)
  await eventually(() => expect(takeover.bot().firstRun).toBeUndefined())

  // Immediate card-answer on an idle chat routes through launchUpdate and carries first-run rules.
  await disposeRig()
  const card = await setupWiredBotChat({ soul: SOUL_V1, firstRun: true })
  await card.deliverAndComplete(BOT_CREATED_KICKOFF, 'bot-created')
  const cardTurn = await card.deliverAndComplete(
    'Connected account sample@example.com.',
    'card-answer'
  )
  expect(card.launchUpdateOrigins).toEqual(['bot-created', 'card-answer'])
  expect(card.planOrigins).toEqual([])
  expect(cardTurn).toContain('## First run')
  expect(cardTurn).toContain(BOT_APPEND_FIRST_RUN_RULES)
  await eventually(() => expect(card.bot().firstRun).toBeUndefined())

  // Owner message with an image attachment routes through launchUpdate and carries first-run rules.
  await disposeRig()
  const attach = await setupWiredBotChat({ soul: SOUL_V1, firstRun: true })
  await attach.deliverAndComplete(BOT_CREATED_KICKOFF, 'bot-created')
  const attachTurn = await attach.sendAndComplete({
    kind: 'message',
    role: 'user',
    blocks: [
      { type: 'text', text: 'Please review this screenshot' },
      { type: 'image-ref', path: '/tmp/sample-screenshot.png' }
    ]
  })
  expect(attach.launchUpdateOrigins).toEqual(['bot-created', 'user'])
  expect(attach.planOrigins).toEqual([])
  expect(attachTurn).toContain('## First run')
  expect(attachTurn).toContain(BOT_APPEND_FIRST_RUN_RULES)
  await eventually(() => expect(attach.bot().firstRun).toBeUndefined())

  // Automation turn after kickoff does not prepend first-run rules and clears firstRun.
  await disposeRig()
  const automated = await setupWiredBotChat({ soul: SOUL_V1, firstRun: true })
  await automated.deliverAndComplete(BOT_CREATED_KICKOFF, 'bot-created')
  const autoTurn = await automated.sendAndComplete(
    textMsg('Run morning triage', {
      origin: 'automation-run',
      memorySource: 'automation:morning-triage'
    })
  )
  expect(autoTurn).not.toContain('## First run')
  await eventually(() => expect(automated.bot().firstRun).toBeUndefined())
  const laterOwner = await automated.sendAndComplete(textMsg('Status?'))
  expect(laterOwner).not.toContain('## First run')

  // Connector turn after kickoff does not prepend first-run rules.
  await disposeRig()
  const connector = await setupWiredBotChat({ soul: SOUL_V1, firstRun: true })
  await connector.deliverAndComplete(BOT_CREATED_KICKOFF, 'bot-created')
  const connectorTurn = await connector.sendAndComplete(
    textMsg('Check the build', { origin: 'connector', memorySource: 'Slack #ops' })
  )
  expect(connectorTurn).not.toContain('## First run')
  await eventually(() => expect(connector.bot().firstRun).toBeUndefined())
})

it('persists agent-authored SOUL.md and MEMORY.md edits so an external revert before restart still resends', async () => {
  let lists: BotTurnLists | null = { chats: RECENT_DIGEST }
  const chat = await setupWiredBotChat({ lists: async () => lists })
  await chat.sendAndComplete(textMsg('Warm up'))
  await waitForContextReceipt()
  await chat.settleTurnEnd(1)
  const beforeKeys = rig!.store.getRecord(SESSION)?.botContextKeys

  const memoryV2 = `${MEMORY_V1}- 2026-11-05 staging deploys run at noon\n`
  await chat.sendAndComplete(textMsg('Update your files'), {
    duringTurn: async (turnId) => {
      await chat.writeSoul(SOUL_V2)
      await chat.writeMemory(memoryV2)
      for (const [suffix, file, content] of [
        ['soul', 'SOUL.md', SOUL_V2],
        ['mem', 'MEMORY.md', memoryV2]
      ]) {
        rig!.providerEvents().appendItem(
          { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-${suffix}` },
          {
            kind: 'tool-call',
            name: 'Write',
            state: 'completed',
            input: { file_path: join(chat.homeDir, file), content }
          },
          { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
        )
      }
    }
  })
  await eventually(() => {
    const keys = rig!.store.getRecord(SESSION)?.botContextKeys
    expect(keys?.soul).toBeDefined()
    expect(keys?.soul).not.toBe(beforeKeys?.soul)
    expect(keys?.memory).toBeDefined()
    expect(keys?.memory).not.toBe(beforeKeys?.memory)
  })

  // Isolate file updates from the normal cold-start list refresh.
  lists = null
  // Unchanged self-edited files skip resend after restart.
  await chat.restartOrca()
  expect(await chat.sendAndComplete(textMsg('After restart unchanged'))).toBe(
    'After restart unchanged'
  )
  await chat.settleTurnEnd(3)

  // Externally revert both files to v1 while Orca is stopped/restarting: resume sees persisted v2 !== disk v1 and resends v1.
  await chat.writeSoul(SOUL_V1)
  await chat.writeMemory(MEMORY_V1)
  await chat.restartOrca()
  const afterRevert = await chat.sendAndComplete(textMsg('After external revert'))
  expect(afterRevert).toContain('Your SOUL.md was updated')
  expect(afterRevert).toContain(SOUL_V1.trim())
  expect(afterRevert).toContain('Your MEMORY.md changed')
  expect(afterRevert).toContain(MEMORY_V1.trim())
})

it('does not let an in-flight turn taken receipt overwrite a compaction clear', async () => {
  const chat = await setupWiredBotChat()
  await chat.sendAndComplete(textMsg('Initial'))
  await chat.writeSoul(SOUL_V2)

  // Hold dispatch open while a compaction commits in flight, then release dispatch so taken runs after compaction.
  const dispatchEntered = Promise.withResolvers<void>()
  const releaseDispatch = Promise.withResolvers<void>()
  rig!.dispatch.mockImplementationOnce(async () => {
    dispatchEntered.resolve()
    await releaseDispatch.promise
    return { state: 'admitted' as const }
  })
  const inFlight = chat.sendAndComplete(textMsg('Turn racing compaction'))
  await dispatchEntered.promise
  await chat.emitCompaction()
  await eventually(() => expect(rig!.store.getRecord(SESSION)?.botContextKeys).toBeUndefined())
  releaseDispatch.resolve()
  await inFlight

  // Pre-compaction keys from the racing turn must not be written back.
  expect(rig!.store.getRecord(SESSION)?.botContextKeys).toBeUndefined()
  const next = await chat.sendAndComplete(textMsg('After racing compaction'))
  expect(next).toContain('Your SOUL.md was updated')
  expect(next).toContain(SOUL_V2.trim())
  expect(next).toContain('Your MEMORY.md changed')
})

it('does not let a delayed turn end overwrite a newer SOUL.md key after compaction', async () => {
  const SOUL_V3 = '# Pip\n\nInclude latency metrics in every status.\n'
  const turn2ReadEntered = Promise.withResolvers<void>()
  const releaseTurn2Read = Promise.withResolvers<void>()
  const chat = await setupWiredBotChat({
    turnEndWaitMs: 10,
    beforeTurnEndRead: async (turnId) => {
      if (turnId === 'turn-2') {
        turn2ReadEntered.resolve()
        await releaseTurn2Read.promise
      }
    }
  })

  await chat.sendAndComplete(textMsg('Warm up'))
  await chat.settleTurnEnd(1)

  // Turn 2 writes SOUL_V2, then its turnEnded pauses before reading journal rows.
  await chat.sendAndComplete(textMsg('Write soul v2'), {
    duringTurn: async (turnId) => {
      await chat.writeSoul(SOUL_V2)
      rig!.providerEvents().appendItem(
        { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-soul` },
        {
          kind: 'tool-call',
          name: 'Write',
          state: 'completed',
          input: { file_path: join(chat.homeDir, 'SOUL.md'), content: SOUL_V2 }
        },
        { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
    }
  })
  await turn2ReadEntered.promise

  // Compaction clears keys; external edit writes SOUL_V3; Turn 3 delivers SOUL_V3 and persists its key.
  await chat.emitCompaction()
  await eventually(() => expect(rig!.store.getRecord(SESSION)?.botContextKeys).toBeUndefined())
  await chat.writeSoul(SOUL_V3)
  const turn3 = await chat.sendAndComplete(textMsg('Post-compaction turn'))
  expect(turn3).toContain(SOUL_V3.trim())
  await waitForContextReceipt()
  const postCompactionSoulKey = rig!.store.getRecord(SESSION)?.botContextKeys?.soul
  expect(postCompactionSoulKey).toBeDefined()

  // Release delayed Turn 2: it must not overwrite Turn 3's newer SOUL_V3 key with stale SOUL_V2.
  releaseTurn2Read.resolve()
  await chat.settleTurnEnd(3)
  expect(rig!.store.getRecord(SESSION)?.botContextKeys?.soul).toBe(postCompactionSoulKey)

  // Returning disk to SOUL_V2 before restart must still deliver SOUL_V2 (agent currently holds SOUL_V3).
  await chat.writeSoul(SOUL_V2)
  await chat.restartOrca()
  const afterRestart = await chat.sendAndComplete(textMsg('After restart'))
  expect(afterRestart).toContain('Your SOUL.md was updated')
  expect(afterRestart).toContain(SOUL_V2.trim())
})

it('persists only the SOUL.md content the turn wrote so a concurrent external edit still arrives after restart', async () => {
  const SOUL_EXTERNAL = '# Pip\n\nAlways link the incident channel.\n'
  const chat = await setupWiredBotChat()
  await chat.sendAndComplete(textMsg('Warm up'))
  await chat.settleTurnEnd(1)

  // Agent writes SOUL_V2, then an external editor overwrites disk with SOUL_EXTERNAL before turn end.
  await chat.sendAndComplete(textMsg('Update soul'), {
    duringTurn: async (turnId) => {
      await chat.writeSoul(SOUL_V2)
      rig!.providerEvents().appendItem(
        { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-soul` },
        {
          kind: 'tool-call',
          name: 'Write',
          state: 'completed',
          input: { file_path: join(chat.homeDir, 'SOUL.md'), content: SOUL_V2 }
        },
        { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
      await chat.writeSoul(SOUL_EXTERNAL)
    }
  })
  await chat.settleTurnEnd(2)

  // Restart must deliver SOUL_EXTERNAL instead of treating the end-of-turn disk read as the agent's own write.
  await chat.restartOrca()
  const resumed = await chat.sendAndComplete(textMsg('After restart'))
  expect(resumed).toContain('Your SOUL.md was updated')
  expect(resumed).toContain(SOUL_EXTERNAL.trim())
})

const EDITED_LISTS = { chats: { key: 'b', text: 'Echo' }, work: { key: '2', text: 'Stopped job' } }

async function startListChat(onStoppedRequest?: () => void) {
  const lists: BotTurnLists = { chats: RECENT_DIGEST, work: { key: '1', text: 'Build' } }
  const chat = await setupWiredBotChat({ lists: async () => lists, onStoppedRequest })
  await chat.sendAndComplete(textMsg('Start'))
  return { chat, lists }
}

function expectOnlyList(text: string, present: string, absent: string) {
  expect(text).toContain(present)
  expect(text).not.toContain(absent)
}

it('resends a possibly delivered list when its old value returns', async () => {
  const { chat, lists } = await startListChat()
  lists.chats = EDITED_LISTS.chats
  rig!.dispatch.mockRejectedValueOnce(new Error('lost acknowledgement'))
  expect(await chat.sendAndComplete(textMsg('Next'))).toContain('Echo')
  lists.chats = RECENT_DIGEST
  expectOnlyList(await chat.sendAndComplete(textMsg('Recover')), 'chat-tango', 'Build')
  expect(await chat.sendAndComplete(textMsg('Again'))).toBe('Again')
})

it('refreshes once after the current provider exits, ignoring late exit reports', async () => {
  const chat = await setupWiredBotChat()
  await chat.sendAndComplete(textMsg('Start'))
  const exit = {
    type: 'ended',
    sessionId: SESSION,
    fence: 1,
    acquisitionGeneration: 'generation-1',
    cause: 'unexpected-exit',
    reason: 'connection lost'
  } as const
  await rig!.host.handleAdapterEvent({ ...exit, acquisitionGeneration: 'older' })
  expect(await chat.sendAndComplete(textMsg('Still here'))).toBe('Still here')
  await rig!.host.handleAdapterEvent(exit)
  expect(await chat.sendAndComplete(textMsg('Recover'))).toContain('chat-tango')
  await rig!.host.handleAdapterEvent(exit)
  expect(await chat.sendAndComplete(textMsg('Again'))).toBe('Again')
})

async function admitListUpdate(update: BotTurnLists) {
  const settled = Promise.withResolvers<void>()
  const { chat, lists } = await startListChat(() => settled.resolve(unrun()))
  Object.assign(lists, update)
  const id = await rig!.workingSend()
  await eventually(async () => expect((await rig!.submission(id))?.handedOverAt).toBeDefined())
  const unrun = () =>
    rig!.host.settleLateDispatch({
      sessionId: SESSION,
      clientMessageId: id,
      state: 'rejected',
      unrun: true,
      ...agentSessionFailureWords(agentSessionFailureFact('cancelled'), { surface: 'rejection' })
    })
  return { chat, lists, id, unrun, settled: settled.promise }
}

it('retries an unrun clear after Stop and immediate workspace sleep', async () => {
  const { chat, settled } = await admitListUpdate({ work: null })
  expect((await rig!.stop()).ok).toBe(true)
  const sleep = await rig!.host.sleepWorkspace(folderWorkspaceKey(HOME_ID))
  expect(sleep.stoppedSessionIds).toContain(SESSION)
  await settled
  expectOnlyList(await chat.sendAndComplete(textMsg('Next')), 'no live work', 'chat-tango')
  expect(await chat.sendAndComplete(textMsg('Again'))).toBe('Again')
})

it('retries only the unrun chat when newer work overlaps Stop', async () => {
  const { chat, lists, id, settled, unrun } = await admitListUpdate(EDITED_LISTS)
  // Delay the unrun notice until the next input is in flight.
  const journal = rig!.journal()
  const settle = journal.settleLateDispatch.bind(journal)
  const dispatched = Promise.withResolvers<void>()
  journal.settleLateDispatch = async (input) => {
    const result = await settle(input)
    if (input.clientMessageId === id) {
      await dispatched.promise
    }
    return result
  }
  expect((await rig!.stop()).ok).toBe(true)
  await eventually(() => expect(rig!.store.getRecord(SESSION)?.lease.claimStatus).toBe('released'))
  lists.work = { key: '3', text: 'Deploy' }
  rig!.dispatch.mockImplementationOnce(async () => {
    dispatched.resolve()
    await rig!.submission(id)
    await rig!.host.serialize(SESSION, async () => {})
    return { state: 'admitted' as const }
  })
  expectOnlyList(await chat.sendAndComplete(textMsg('Next')), 'Deploy', 'Echo')
  await settled
  expectOnlyList(await chat.sendAndComplete(textMsg('Recover')), 'Echo', 'Deploy')
  await unrun()
  expect(await chat.sendAndComplete(textMsg('Again'))).toBe('Again')
})

it('keeps first-run rules for the owner when kickoff is refused and an automation completes first', async () => {
  const chat = await setupWiredBotChat({ soul: SOUL_V1, firstRun: true })
  rig!.dispatch.mockResolvedValueOnce({
    state: 'rejected',
    ...agentSessionFailureWords(agentSessionFailureFact('notSignedIn'), { surface: 'rejection' })
  })
  const kickoff = await deliver(
    rig!.host,
    rig!.host,
    BOT_ID,
    SESSION,
    BOT_CREATED_KICKOFF,
    'bot-created'
  )
  expect(kickoff.outcome).toMatchObject({
    kind: 'sent',
    submission: expect.objectContaining({ dispatchState: 'rejected' })
  })
  expect(chat.bot().firstRun).toBe(true)

  const autoTurn = await chat.sendAndComplete(
    textMsg('Run morning triage', {
      origin: 'automation-run',
      memorySource: 'automation:morning-triage'
    })
  )
  expect(autoTurn).not.toContain('## First run')

  const ownerTurn = await chat.sendAndComplete(textMsg('Hello!'))
  expect(ownerTurn).toContain('## First run')
})

it('resends SOUL.md after partial Claude Edit or Codex diff self-edits, including a revert, and still detects external edits', async () => {
  const SOUL_V3 = '# Pip\n\nAdd rollback links to deploy summaries.\n'
  const SOUL_OUTSIDE = '# Pip\n\nPost updates in #release-status.\n'
  const chat = await setupWiredBotChat()
  await chat.sendAndComplete(textMsg('Warm up'))
  await chat.settleTurnEnd(1)

  // A partial Edit leaves the agent's copy unknown, so restoring SOUL_V1 still resends.
  await chat.sendAndComplete(textMsg('Refine soul with Edit'), {
    duringTurn: async (turnId) => {
      await chat.writeSoul(SOUL_V2)
      rig!.providerEvents().appendItem(
        { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-edit` },
        {
          kind: 'tool-call',
          name: 'Edit',
          state: 'completed',
          input: {
            file_path: join(chat.homeDir, 'SOUL.md'),
            old_string: 'Keep status updates to three lines.',
            new_string: 'Include the deploy SHA in every update.'
          }
        },
        { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
    }
  })
  await chat.settleTurnEnd(2)
  await chat.writeSoul(SOUL_V1)
  const afterEdit = await chat.sendAndComplete(textMsg('After Claude Edit'))
  expect(afterEdit).toContain('Your SOUL.md was updated')
  expect(afterEdit).toContain(SOUL_V1.trim())
  await chat.settleTurnEnd(3)

  // Codex patch diff on SOUL.md invalidates the known copy as well.
  await chat.sendAndComplete(textMsg('Refine soul with Codex patch'), {
    duringTurn: async (turnId) => {
      await chat.writeSoul(SOUL_V3)
      const patchHead = [
        '--- a/SOUL.md',
        '+++ b/SOUL.md',
        '@@ -3 +3 @@',
        '-Keep status updates to three lines.',
        '+Add rollback links to deploy summaries.'
      ].join('\n')
      rig!.providerEvents().appendItem(
        { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-diff` },
        {
          kind: 'diff',
          path: join(chat.homeDir, 'SOUL.md'),
          patch: {
            head: patchHead,
            byteLength: Buffer.byteLength(patchHead, 'utf8'),
            digest: 'a'.repeat(64),
            truncated: false
          }
        },
        { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
    }
  })
  await chat.settleTurnEnd(4)
  await chat.writeSoul(SOUL_V1)
  const afterPatch = await chat.sendAndComplete(textMsg('After Codex patch'))
  expect(afterPatch).toContain('Your SOUL.md was updated')
  expect(afterPatch).toContain(SOUL_V1.trim())
  await chat.settleTurnEnd(5)

  await chat.writeSoul(SOUL_OUTSIDE)
  const afterOutside = await chat.sendAndComplete(textMsg('After outside edit'))
  expect(afterOutside).toContain('Your SOUL.md was updated')
  expect(afterOutside).toContain(SOUL_OUTSIDE.trim())
  await chat.settleTurnEnd(6)
})

it.each([true, false])(
  'clears the persisted SOUL.md key after a partial edit so a revert after restart still sends it (native memory %s)',
  async (nativeMemoryOn) => {
    const chat = await setupWiredBotChat({ nativeMemoryOn })
    await chat.sendAndComplete(textMsg('Warm up'))
    await chat.settleTurnEnd(1)
    await eventually(() =>
      expect(rig!.store.getRecord(SESSION)?.botContextKeys?.soul).toBeDefined()
    )

    await chat.sendAndComplete(textMsg('Refine soul with Edit'), {
      duringTurn: async (turnId) => {
        await chat.writeSoul(SOUL_V2)
        rig!.providerEvents().appendItem(
          { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-edit` },
          {
            kind: 'tool-call',
            name: 'Edit',
            state: 'completed',
            input: {
              file_path: join(chat.homeDir, 'SOUL.md'),
              old_string: 'Keep status updates to three lines.',
              new_string: 'Include the deploy SHA in every update.'
            }
          },
          { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
        )
      }
    })
    await chat.settleTurnEnd(2)
    await eventually(() => {
      const keys = rig!.store.getRecord(SESSION)?.botContextKeys
      expect(keys?.soul).toBeUndefined()
      expect(keys?.recentChats).toBeDefined()
    })

    await chat.writeSoul(SOUL_V1)
    await chat.restartOrca()
    const resumed = await chat.sendAndComplete(textMsg('After restart'))
    expect(resumed).toContain('Your SOUL.md was updated')
    expect(resumed).toContain(SOUL_V1.trim())
  }
)
