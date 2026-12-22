import { it, expect } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import { observeWorking, observedReceipt } from './observed-receipts'
it('attributes only actual consuming reads, subsequent activity and replies from the recipient', () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const runId = db.createRun({
      objective: 'mail',
      coordinatorHandle: 'coord',
      coordinatorPaneKey: null
    }).id
    const send = (from: string, to: string, threadId?: string, replyTo?: string) =>
      db.insertMessage({ from, to, subject: 'mail', body: 'body', runId, threadId, replyTo })
    const message = send('a', 'b')
    const receipt = () => observedReceipt(db, message).receipt?.state
    db.markAsDelivered([message.id], 'b')
    expect(receipt()).toBeUndefined()
    db.markAsRead([message.id], { kind: 'terminal', handle: 'b' })
    observeWorking(db, 'terminal:c')
    db.insertMessage({
      from: 'b',
      to: 'a',
      subject: 'heartbeat',
      runId,
      type: 'heartbeat',
      threadId: message.id
    })
    expect(receipt()).toBe('Seen')
    observeWorking(db, 'terminal:b')
    send('c', 'a', message.id)
    expect(receipt()).toBe('Working')
    const second = send('a', 'b', message.id)
    db.markAsRead([second.id], { kind: 'terminal', handle: 'b' })
    send('b', 'a', message.id)
    expect(receipt()).toBe('Working')
    send('b', 'a', message.id, message.id)
    observeWorking(db, 'terminal:b')
    expect(observedReceipt(db, second).receipt?.state).toBe('Working')
    expect(receipt()).toBe('Done')
    const dropped = send('a', 'b')
    db.markAsRead([dropped.id], { kind: 'dropped', why: 'cancelled' })
    expect(observedReceipt(db, dropped)).toEqual({})
  } finally {
    db.close()
  }
})
