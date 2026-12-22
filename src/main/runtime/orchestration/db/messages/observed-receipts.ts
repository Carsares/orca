import type { OrchestrationDb } from '../orchestration-db'
import type { MessageRow } from '../orchestration-records'
import { exposeUtcTimestamp } from '../utc-timestamp'
import { stampQuestionTakes, mailTakerKey, type MailTaker } from './mail-taker'
import { messageIdBindings } from './message-read-mailboxes'

export function observeRead(db: OrchestrationDb, ids: readonly string[], taker: MailTaker) {
  stampQuestionTakes(db, ids, taker, { inTurn: true })
  if (taker.kind !== 'terminal' && taker.kind !== 'session') {
    return
  }
  const { idSet, params } = messageIdBindings(ids)
  db.db
    .prepare(`INSERT OR IGNORE INTO mail_receipts(message_id,party,seen_at)
 SELECT id,?,? FROM messages WHERE id IN (${idSet}) AND read=0 AND delivery_contract='current_delivery'`)
    .run(mailTakerKey(taker), Date.now(), ...params)
}

export function observeWorking(db: OrchestrationDb, party: string, at = Date.now()) {
  db.db
    .prepare(`UPDATE mail_receipts SET working_at=? WHERE party=? AND working_at IS NULL AND seen_at<=?
 AND NOT EXISTS (SELECT 1 FROM messages m JOIN messages r ON r.thread_id=COALESCE(m.thread_id,m.id)
 WHERE m.id=mail_receipts.message_id AND r.reply_to=m.id AND r.sequence>m.sequence AND r.from_handle=m.to_handle
 AND r.to_handle=m.from_handle AND r.run_id=m.run_id AND r.delivery_contract='current_delivery' AND r.type!='heartbeat')`)
    .run(at, party, at)
}

export function observedReceipt(db: OrchestrationDb, message: MessageRow) {
  if (message.delivery_contract && message.delivery_contract !== 'current_delivery') {
    return {}
  }
  const row = db.db
    .prepare(`SELECT seen_at,working_at,
 (SELECT created_at FROM messages WHERE thread_id=? AND reply_to=? AND sequence>? AND from_handle=? AND to_handle=? AND run_id=?
 AND delivery_contract='current_delivery' AND type!='heartbeat' ORDER BY sequence LIMIT 1) AS done
 FROM (SELECT 1) LEFT JOIN mail_receipts ON message_id=?`)
    .get(
      message.thread_id ?? message.id,
      message.id,
      message.sequence,
      message.to_handle,
      message.from_handle,
      message.run_id,
      message.id
    )
  const seenAt = typeof row?.seen_at === 'number' ? new Date(row.seen_at).toISOString() : undefined
  const workingAt =
    typeof row?.working_at === 'number' ? new Date(row.working_at).toISOString() : undefined
  const doneAt = typeof row?.done === 'string' ? exposeUtcTimestamp(row.done) : undefined
  return doneAt || seenAt
    ? {
        receipt: {
          state: doneAt ? 'Done' : workingAt ? 'Working' : 'Seen',
          seenAt,
          workingAt,
          doneAt
        }
      }
    : {}
}
