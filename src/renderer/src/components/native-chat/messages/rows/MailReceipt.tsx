import { useEffect, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  orchestrationMailNotice,
  type AgentMessageSource
} from '../../../../../../shared/agent-session/journal/agent-session-message-source'

function subscribeToMailReceipt(
  environmentId: string | undefined,
  run: string,
  receiptId: string,
  onState: (state: string | undefined) => void
): () => void {
  const controller = new AbortController()

  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = false
  let done = false
  let delay = 5000
  const refresh = async () => {
    clearTimeout(timer)
    if (controller.signal.aborted || pending || done || document.hidden) {
      return
    }
    pending = true
    try {
      const result = await callRuntimeRpc<{ receipt?: { state: string } }>(
        environmentId ? { kind: 'environment', environmentId } : { kind: 'local' },
        'orchestration.inbox',
        { run, receiptId, limit: 1 },
        { signal: controller.signal, timeoutMs: 5000 }
      )
      if (!controller.signal.aborted) {
        const state = result.receipt?.state
        done = state === 'Done'
        onState(state)
      }
    } catch {
      // Keep the last observation while a host reconnects.
    } finally {
      pending = false
      if (!controller.signal.aborted && !done && !document.hidden) {
        timer = setTimeout(refresh, delay)
        delay = Math.min(delay * 2, 60000)
      }
    }
  }
  void refresh()
  document.addEventListener('visibilitychange', refresh)
  return () => {
    controller.abort()
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', refresh)
  }
}

export function MailReceipt({
  from,
  target,
  id
}: {
  from: AgentMessageSource
  target?: RuntimeClientTarget
  id?: string
}) {
  const t = useTranslate()
  const messages = orchestrationMailNotice(from)?.messages
  const item = id
    ? messages?.find((row) => row.messageId === id)
    : messages?.length === 1
      ? messages[0]
      : undefined
  const [snapshot, setSnapshot] = useState<{ key: string; state: string }>()
  const environmentId = target?.kind === 'environment' ? target.environmentId : undefined
  const run = item?.runId
  const receiptId = item?.messageId
  const key = JSON.stringify([environmentId, run, receiptId])
  useEffect(() => {
    if (!run || !receiptId) {
      return
    }
    return subscribeToMailReceipt(environmentId, run, receiptId, (state) => {
      setSnapshot(state ? { key, state } : undefined)
    })
  }, [environmentId, run, receiptId, key])
  const state = snapshot?.key === key ? snapshot.state : undefined
  const label =
    state === 'Done'
      ? t('mail.receipt.done', 'Done')
      : state === 'Working'
        ? t('mail.receipt.working', 'Working')
        : state === 'Seen'
          ? t('mail.receipt.seen', 'Seen')
          : null
  return label ? <span className="text-xs text-chat-foreground-faint">{label}</span> : null
}
