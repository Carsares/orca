import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from '../../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_SESSION as SESSION,
  HOST_TEST_THREAD as THREAD
} from '../../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { readTestJournalItems } from '../../../native-chat/agent-session-journal/chat-reads/journal-observation.test-support'
import { createCodexJournalTranslator } from '../journal/codex-structured-journal-translation'
import type { CodexJournalTranslator } from '../journal/codex-structured-journal-contracts'
import { CodexBackgroundTaskTracker } from './codex-background-task-tracker'
import { reconcileRestatedCodexCommands } from './codex-restated-command-reconcile'

const DEV = {
  type: 'commandExecution',
  id: 'dev',
  status: 'inProgress',
  source: 'unifiedExecStartup',
  processId: 'p-dev',
  command: 'npm run dev'
}

let rig: QueuedMessageTestRig
let translator: CodexJournalTranslator
let tracker: CodexBackgroundTaskTracker

beforeEach(async () => {
  rig = await createQueuedMessageTestRig()
  tracker = new CodexBackgroundTaskTracker(THREAD)
})

afterEach(async () => {
  translator.dispose()
  await rig.dispose()
})

function frame(method: string, params: Record<string, unknown>): void {
  const event = {
    type: 'notification' as const,
    sessionId: SESSION,
    threadId: THREAD,
    method,
    params
  }
  expect(translator.handle(event)).toMatchObject({ accepted: true })
  tracker.observe(event)
}

/** The agent works on turn-1 with a background command running and two follow-ups queued. */
async function workWithCommandAndQueue(): Promise<string[]> {
  const first = await rig.workingSend()
  translator = createCodexJournalTranslator({
    sessionId: SESSION,
    primaryThreadId: () => THREAD,
    sink: rig.providerEvents()
  })
  await rig.settleAccepted(first, 'work')
  frame('turn/started', { turn: { id: 'turn-work' } })
  frame('item/started', { turnId: 'turn-work', item: DEV })
  const queued = [rig.send('second', 'queue-if-active'), rig.send('third', 'queue-if-active')]
  for (const { result } of queued) {
    expect(await result).toMatchObject({ ok: true, value: { queued: {} } })
  }
  return queued.map(({ id }) => id)
}

const reconcile = (listed: { processId: string; itemId: string }[]) =>
  reconcileRestatedCodexCommands(
    { request: async () => ({ data: listed, nextCursor: null }) },
    tracker,
    { timeoutMs: 1000, isCurrent: () => true }
  )

const dispatched = () =>
  rig.dispatch.mock.calls.map(([{ body }]) => body.blocks.map((b) => 'text' in b && b.text).join())

const commandRows = async () =>
  (await readTestJournalItems(rig.journal())).flatMap(({ body }) =>
    body.kind === 'tool-call' ? [body.state] : []
  )

it('keeps queued follow-ups waiting, in order, while the turn that runs the command is active', async () => {
  const queued = await workWithCommandAndQueue()

  // The list can't name a command its turn still owns, so an empty one proves nothing.
  expect(await reconcile([])).toEqual([])
  expect(tracker.relayOpenWork(true).command).toEqual([[THREAD, 'dev']])
  await eventually(async () => expect(await commandRows()).toEqual(['running']))
  expect((await rig.drafts()).map(({ messageId }) => messageId)).toEqual(queued)
  expect(dispatched()).toEqual(['work on this'])

  frame('turn/completed', { turn: { id: 'turn-work', status: 'completed' } })
  await eventually(() => expect(dispatched()).toEqual(['work on this', 'second']))
  // One follow-up per turn: the third waits for the second's own turn.
  expect((await rig.drafts()).map(({ messageId }) => messageId)).toEqual([queued[1]])
  // The command really runs, so it stays open work.
  expect(await reconcile([{ processId: 'p-dev', itemId: 'dev' }])).toEqual([])
  expect(tracker.relayOpenWork(false).command).toEqual([[THREAD, 'dev']])
})

it('ends a command Codex no longer runs, leaving no open work, and the queue drains to the end', async () => {
  const queued = await workWithCommandAndQueue()
  frame('turn/completed', { turn: { id: 'turn-work', status: 'completed' } })
  await eventually(() => expect(dispatched()).toEqual(['work on this', 'second']))
  expect(tracker.state?.tasks).toHaveLength(1)

  const ended = await reconcile([])
  expect(translator.settleGoneCommands(ended)).toMatchObject({ accepted: true })
  await eventually(async () => expect(await commandRows()).toEqual(['failed']))
  expect(ended).toEqual([{ threadId: THREAD, itemId: 'dev' }])
  expect(tracker.state).toBeNull()
  expect(tracker.relayOpenWork(false).command).toEqual([])

  await rig.settleAccepted((await rig.handoff(queued[0]!))!.clientMessageId, 'second')
  frame('turn/started', { turn: { id: 'turn-second' } })
  frame('turn/completed', { turn: { id: 'turn-second', status: 'completed' } })
  await eventually(() => expect(dispatched()).toEqual(['work on this', 'second', 'third']))
  expect(await rig.drafts()).toEqual([])
})
