import { expect, it } from 'vitest'
import { createStructuredSessionSelectionController } from '../../../../../../../shared/agent-session/options/selection/structured-agent-session-selection-operations'
import {
  createStructuredAgentSessionOptionsWriteOwner,
  acceptedStructuredSessionSelectionOutcome
} from '../../../../../../../shared/agent-session/options/reconciliation/structured-agent-session-options-write-owner'
import { createStructuredAgentSessionOptionState } from '../../../../../../../shared/agent-session/options/structured-agent-session-options'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { applyNativeChatModelPreset } from './native-chat-model-presets'

it('keeps accepted preset picks out of launch defaults and stops before a paid tier on refusal', async () => {
  const remembered: unknown[] = []
  const controller = createStructuredSessionSelectionController((picks) =>
    remembered.push(...picks)
  )
  const view = createStructuredAgentSessionOptionState('codex', { models: [], modelApply: {} })
  let refuse = true
  const read = (): SessionOptionDescriptor[] =>
    Object.entries({
      model: ['a', 'b'],
      effort: ['low', 'high'],
      serviceTier: ['default', 'fast']
    }).map(([id, choices]) => ({
      id,
      label: id,
      transport: 'agent-session',
      settable: true,
      valueSource: 'default',
      kind: {
        type: 'select',
        currentValue: controller.overlay()[id] ?? choices[0],
        choices: choices.map((value) => ({ value, label: value }))
      }
    }))
  const writer = createStructuredAgentSessionOptionsWriteOwner(() => ({
    controller,
    view,
    record: view.record,
    snapshot: read(),
    ready: true,
    providerStarting: false,
    existingChat: false,
    isCurrentContext: () => true,
    revalidate: () => {},
    revalidateOn: 'settled',
    flush: () => {
      for (const op of controller.pending()) {
        void controller.transmit(op, async () =>
          refuse && op.key === 'effort'
            ? { kind: 'refused' }
            : acceptedStructuredSessionSelectionOutcome(op)
        )
      }
    }
  }))
  const apply = () =>
    applyNativeChatModelPreset(
      { model: 'b', effort: 'high', speed: { id: 'serviceTier', value: 'fast' } },
      read,
      (id, value) => writer.setOption(id, value, { requireConfirmed: true, sessionOnly: true })
    )
  expect(await apply()).toBe(false)
  expect(controller.current('serviceTier')).toBeUndefined()
  refuse = false
  expect(await apply()).toBe(true)
  expect(controller.overlay()).toEqual({ model: 'b', effort: 'high', serviceTier: 'fast' })
  expect(remembered).toEqual([])
  await writer.setOption('model', 'a')
  expect(remembered).toEqual([{ modelId: 'a', optionId: 'model', value: 'a' }])
})
