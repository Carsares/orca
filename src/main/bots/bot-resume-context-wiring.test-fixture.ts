// End-to-end bot turn context persistence across idle eviction, compaction, Orca restart, and firstRun.
import { mkdirSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from 'vitest'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalMessageItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import { agentSessionMessagePayload } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { claudeCompactionRow } from '../claude/structured/journal/claude-journal-compactions'
import {
  HOST_TEST_LOCATION,
  HOST_TEST_NOW,
  HOST_TEST_SESSION as SESSION,
  HOST_TEST_THREAD as THREAD,
  hostTestOperationId
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { writeStructuredAgentSessionOrcaNote } from '../native-chat/agent-session-wire/structured-agent-session-orca-note'

import { subscribeTurnContextFeeds } from '../runtime/agent-session/installation/structured-agent-session-turn-context-feeds'

import { deliver, type BotChatSender } from './bot-chat-delivery'
import { botFirstRun } from './bot-first-run'
import { localBotHomeFilesystem } from './bot-home'
import { createBotMemoryRecord } from './bot-memory-record'

import { botSessionInstructions } from './bot-session-instructions'
import { createBotTurnContext } from './bot-turn-context'

import {
  type WiredChatOptions,
  type WiredBotState,
  HOME_ID,
  BOT_ID,
  SOUL_V1,
  MEMORY_V1,
  RECENT_DIGEST,
  sentText
} from './bot-resume-context-data.test-fixture'

export let rig: QueuedMessageTestRig | undefined

export async function disposeRig() {
  await rig?.dispose()
  rig = undefined
}

/** Wire real botSessionInstructions + createBotTurnContext + StructuredAgentSessionHost together. */
export async function setupWiredBotChat(options?: WiredChatOptions) {
  const soul = options?.soul ?? SOUL_V1
  let botState: WiredBotState = {
    id: BOT_ID,
    name: 'Pip',
    agent: 'claude',
    folderWorkspaceId: HOME_ID,
    chatSessionId: SESSION,
    ...(options?.firstRun ? { firstRun: true } : {}),
    ...(options?.nativeMemoryOn === false ? { nativeMemory: { on: false } } : {})
  }
  let memoryRecord = createBotMemoryRecord(localBotHomeFilesystem)
  const makeTurnContext = () => {
    memoryRecord = createBotMemoryRecord(localBotHomeFilesystem)
    return createBotTurnContext(
      localBotHomeFilesystem,
      botFirstRun(
        () => botState,
        async () => {
          botState = { ...botState, firstRun: undefined }
        }
      ),
      undefined,
      undefined,
      memoryRecord,
      undefined,
      options?.lists ?? (async () => ({ chats: RECENT_DIGEST })),
      undefined,
      () => botState,
      options?.turnEndWaitMs
    )
  }
  let turnContext = makeTurnContext()
  let homeDir = ''
  let turnSeq = 0
  let turnEnds = 0
  let now = HOST_TEST_NOW
  const planOrigins: string[] = []
  const launchUpdateOrigins: string[] = []

  const location = {
    ...HOST_TEST_LOCATION,
    workspaceId: folderWorkspaceKey(HOME_ID),
    workspaceKind: 'folder' as const
  }
  const launchedOnAcquire = async () => {
    if (!homeDir) {
      return
    }
    const record = rig?.store.getRecord(SESSION)
    await botSessionInstructions(
      turnContext,
      [botState],
      record
        ? { ...record, instructionsEachStart: false }
        : {
            sessionId: SESSION,
            provider: 'claude',
            location,
            providerHandleChain: [],
            instructionsEachStart: false
          },
      homeDir
    )
  }

  const wiredTurnContext = {
    plan: (...args: Parameters<typeof turnContext.plan>) => {
      planOrigins.push(args[1].origin ?? 'user')
      return turnContext.plan(...args)
    },
    launchUpdate: (...args: Parameters<NonNullable<typeof turnContext.launchUpdate>>) => {
      launchUpdateOrigins.push(args[1].origin ?? 'user')
      return turnContext.launchUpdate?.(...args) ?? Promise.resolve(null)
    },
    launchedInstructions: (id: string) => turnContext.launchedInstructions?.(id) ?? null,
    compacted: (id: string) => turnContext.compacted?.(id),
    providerDisconnected: (id: string) => turnContext.providerDisconnected?.(id),
    unrun: (id: string, messageId: string) => turnContext.unrun?.(id, messageId),
    compactionGeneration: (id: string) => turnContext.compactionGeneration?.(id) ?? 0,
    handedOver: (id: string, msg: AgentJournalMessageItem) => turnContext.handedOver?.(id, msg),
    turnRunning: (id: string) => turnContext.turnRunning?.(id),
    turnEnded: (...args: Parameters<NonNullable<typeof turnContext.turnEnded>>) => {
      turnEnds += 1
      const [sessionId, turnId, readItems, ...rest] = args
      const wrappedRead: typeof readItems = options?.beforeTurnEndRead
        ? async (since) => {
            await options.beforeTurnEndRead?.(turnId)
            return readItems(since)
          }
        : readItems
      turnContext.turnEnded?.(sessionId, turnId, wrappedRead, ...rest)
    },
    turnReplied: (...args: Parameters<NonNullable<typeof turnContext.turnReplied>>) =>
      turnContext.turnReplied?.(...args)
  }

  const wireFeeds = () =>
    subscribeTurnContextFeeds(
      rig!.host,
      wiredTurnContext,
      (sessionId, clientMessageId, body) =>
        writeStructuredAgentSessionOrcaNote(rig!.host, sessionId, clientMessageId, body),
      (sessionId, keys) =>
        void rig!.store.updateRecord(sessionId, { kind: 'bot-context-keys', keys }).catch(() => {})
    )

  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    restartable: true,
    linksOnOpen: true,
    idleSweep: { intervalMs: 3_600_000, idleMs: () => 30 * 60_000 },
    now: () => now,
    location,
    attach: { providerHandle: undefined },
    beforeAttach: (_host, root) => {
      homeDir = join(root, 'pip-home')
      mkdirSync(homeDir, { recursive: true })
      writeFileSync(join(homeDir, 'SOUL.md'), soul)
      writeFileSync(join(homeDir, 'MEMORY.md'), MEMORY_V1)
    },
    hostDeps: {
      turnContext: wiredTurnContext
    },
    wrapAdapter: (scripted) => ({
      ...scripted,
      awaitStoppedRequestEnd: async () => options?.onStoppedRequest?.(),
      acquire: async (input) => {
        await launchedOnAcquire()
        return scripted.acquire(input)
      }
    })
  })
  wireFeeds()

  const completeTurn = async (
    sendId: string,
    duringTurn?: (turnId: string) => Promise<void>
  ): Promise<void> => {
    turnSeq += 1
    const turnId = `turn-${turnSeq}`
    await rig!.settleAccepted(sendId, turnId)
    rig!
      .providerEvents()
      .appendItem(
        { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-open` },
        { kind: 'turn', turnId, state: 'running', userItemId: `orca:${sendId}` },
        { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
    await duringTurn?.(turnId)
    rig!
      .providerEvents()
      .appendItem(
        { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-reply` },
        { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'Done.' }] },
        { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
    rig!.providerEvents().appendItem(
      { provider: 'claude', sessionId: THREAD, uuid: `${turnId}-open` },
      {
        kind: 'turn',
        turnId,
        state: 'completed',
        outcome: 'success',
        userItemId: `orca:${sendId}`
      },
      { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
    )
    rig!.providerEvents().publish()
    await rig!.host.flushStreamedEvents(SESSION)
  }

  const sendAndComplete = async (
    body: AgentJournalMessageItem,
    {
      internal = false,
      duringTurn
    }: { internal?: boolean; duringTurn?: (turnId: string) => Promise<void> } = {}
  ): Promise<string> => {
    const beforeDispatches = rig!.dispatch.mock.calls.length
    const sendId = hostTestOperationId()
    const fence = rig!.store.getRecord(SESSION)!.lease.runtimeFence
    const fields = { body: agentSessionMessagePayload(body) }
    const env = rig!.envelope(fields, 'agentSession.send', sendId)
    const sent = await rig!.host.send(QUEUED_RIG_CALLER, {
      envelope: { ...env, expectedRuntimeFence: fence },
      body,
      ...(internal ? {} : { userSend: true as const })
    })
    if (!sent.ok) {
      throw new Error(`send refused: ${JSON.stringify(sent)}`)
    }
    await eventually(() => expect(rig!.dispatch.mock.calls.length).toBe(beforeDispatches + 1))
    const dispatched = rig!.dispatch.mock.calls.at(-1)?.[0]
    await completeTurn(sendId, duringTurn)
    return dispatched ? sentText(dispatched.body) : ''
  }

  const deliverAndComplete = async (text: string, from?: BotChatSender): Promise<string> => {
    const beforeDispatches = rig!.dispatch.mock.calls.length
    const delivered = deliver(rig!.host, rig!.host, BOT_ID, SESSION, text, from)
    await eventually(() => expect(rig!.dispatch.mock.calls.length).toBe(beforeDispatches + 1))
    const dispatched = rig!.dispatch.mock.calls.at(-1)?.[0]
    await completeTurn(dispatched!.clientMessageId)
    await delivered
    return dispatched ? sentText(dispatched.body) : ''
  }

  const idleEvict = async () => {
    now += 31 * 60_000
    await rig!.host.collaboratorsForTests().lifetime.idleSweep.tick()
    await eventually(() =>
      expect(rig!.host.collaboratorsForTests().sessions.get(SESSION)?.child).toBeUndefined()
    )
  }

  const restartOrca = async () => {
    await rig!.crashRestartHostFromDisk()
    turnContext = makeTurnContext()
    wireFeeds()
    const record = rig!.store.getRecord(SESSION)
    expect(record).toBeDefined()
    if (options?.legacyNoKeys) {
      await rig!.store.updateRecord(SESSION, { kind: 'clear-bot-context-keys' })
    }
  }

  return {
    homeDir,
    bot: () => botState,
    planOrigins,
    launchUpdateOrigins,
    sendAndComplete,
    deliverAndComplete,
    idleEvict,
    restartOrca,
    writeSoul: (text: string) => writeFile(join(homeDir, 'SOUL.md'), text),
    writeMemory: (text: string) => writeFile(join(homeDir, 'MEMORY.md'), text),
    settleTurnEnd: async (expectedCount: number) => {
      await eventually(() => expect(turnEnds).toBeGreaterThanOrEqual(expectedCount))
      await memoryRecord.after(BOT_ID, async () => undefined)
    },
    emitCompaction: async () => {
      rig!.providerEvents().appendItem(
        { provider: 'claude', sessionId: THREAD, uuid: `compact-${++turnSeq}` },
        claudeCompactionRow({
          type: 'system',
          subtype: 'compact_boundary',
          compact_metadata: { pre_tokens: 180_000, post_tokens: 40_000 }
        }),
        { turnScope: AGENT_JOURNAL_THREAD_SCOPE, lifecycle: true }
      )
      rig!.providerEvents().publish()
      await rig!.host.flushStreamedEvents(SESSION)
    }
  }
}
