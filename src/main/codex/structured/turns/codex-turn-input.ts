import { refuseLiveInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-dispatch-input'
import { SendAudioBlock } from '../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { AGENT_SESSION_ATTACHMENT_MAX_BYTES } from '../../../../shared/agent-session/agent-session-attachments'
import { pickedSkillsInText } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { CodexTurnHost } from './codex-structured-turn-contract'
import { StructuredAgentSessionInputNotAdmitted } from '../../../native-chat/agent-session-wire/delivery/structured-agent-session-input-admission'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { codexDispatchRejection } from './codex-structured-turn-end-settlement'
export function turnInputFor(
  host: Pick<CodexTurnHost, 'skillReport'>,
  body: AgentJournalMessageItem,
  /** Leads the person's words, as the first text Codex reads. */
  mcpAppContext?: string,
  audioPaths?: ReadonlyMap<string, number>
): Record<string, unknown>[] {
  const input: Record<string, unknown>[] = mcpAppContext
    ? [{ type: 'text', text: mcpAppContext }]
    : []
  let audioBytes = 0
  let text = ''
  for (const block of body.blocks) {
    const path = block.type === 'text' && block.audioPath
    const size = path && audioPaths?.get(path)
    if (path && size) {
      audioBytes += size
      if (audioBytes > AGENT_SESSION_ATTACHMENT_MAX_BYTES) {
        throw new StructuredAgentSessionInputNotAdmitted({
          state: 'rejected',
          ...codexDispatchRejection({
            ...agentSessionFailureFact('attachmentInvalid', {
              attachment: { reason: 'totalTooLarge', limit: AGENT_SESSION_ATTACHMENT_MAX_BYTES }
            }),
            neverReachedAgent: true
          })
        })
      }
      input.push({ type: 'localAudio', path })
    } else if (block.type === 'text' && block.text.length > 0) {
      input.push({ type: 'text', text: block.text })
      text += `${block.text}\n`
    } else if (block.type === 'audio') {
      if (!SendAudioBlock.safeParse(block).success) {
        refuseLiveInput()
      }
      input.push({ type: 'audio', url: block.dataUrl })
    } else if (block.type === 'image-ref' && block.path) {
      input.push({ type: 'localImage', path: block.path })
    } else if (block.type === 'image-ref' && block.url) {
      input.push({ type: 'image', url: block.url })
    }
  }
  // Unknown skill paths suppress plain $name resolution, so send only loaded files when known.
  for (const skill of pickedSkillsInText(text, body.skills ?? [])) {
    if (host.skillReport?.hasSkillPath(skill.path) !== false) {
      input.push({ type: 'skill', name: skill.name, path: skill.path })
    }
  }
  return input
}
