import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type {
  SessionOptionsSurface,
  SessionOptionDescriptor
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  currentNativeChatModelPreset,
  MODEL_PRESET_SLOTS,
  sameNativeChatModelPreset,
  useNativeChatModelPresets,
  type ModelPresetSlot
} from './native-chat-model-presets'

export function NativeChatModelPresets({
  session,
  rows,
  busy
}: {
  session: NonNullable<SessionOptionsSurface['sessionPreset']>
  rows: readonly SessionOptionDescriptor[]
  busy: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const { presets, save } = useNativeChatModelPresets(session.scope)
  const [slot, setSlot] = useState<ModelPresetSlot>(1)
  const [applying, setApplying] = useState(false)
  const current = currentNativeChatModelPreset(rows)
  const preset = presets[slot - 1]
  if (!current && !presets.some(Boolean)) {
    return null
  }
  const fast =
    preset &&
    (preset.speed.id === 'fastMode' ? preset.speed.value : preset.speed.value !== 'default')
  const speed =
    preset?.speed.id === 'serviceTier'
      ? preset.speed.value
      : fast
        ? t('components.native-chat.modelPresets.fast', 'Fast')
        : t('components.native-chat.modelPresets.standard', 'Standard')
  const disabled = busy || applying || sameNativeChatModelPreset(current, preset)
  const apply = async () => {
    if (!preset || disabled) {
      return
    }
    setApplying(true)
    let applied = false
    try {
      applied = await session.apply(preset)
    } catch {
      // A previous option may already have been accepted.
    }
    setApplying(false)
    if (applied) {
      return
    }
    toast.error(
      t(
        'components.native-chat.modelPresets.failed',
        'Preset incomplete. Check model, effort and speed before sending.'
      )
    )
  }
  return (
    <div className="shrink-0 border-t border-border p-2 text-xs">
      <div className="flex items-center gap-1">
        <span className="mr-auto text-muted-foreground">
          {t('components.native-chat.modelPresets.title', 'Chat presets')}
        </span>
        {MODEL_PRESET_SLOTS.map((id) => (
          <Button
            type="button"
            key={id}
            size="xs"
            variant={slot === id ? 'secondary' : 'ghost'}
            aria-pressed={slot === id}
            onClick={() => setSlot(id)}
          >
            {id}
          </Button>
        ))}
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={disabled || !current}
          onClick={() => {
            if (current && !save(slot, current)) {
              toast.error(
                t('components.native-chat.modelPresets.storage', 'Could not save preset.')
              )
            }
          }}
        >
          {preset
            ? t('components.native-chat.modelPresets.replace', 'Replace')
            : t('components.native-chat.modelPresets.save', 'Save')}
        </Button>
      </div>
      {preset ? (
        <div className="mt-1 flex items-center gap-2">
          <span className="min-w-0 flex-1 break-all">
            {preset.model} · {preset.effort} · {speed}
            {fast ? (
              <span className="block text-warning">
                {t('components.native-chat.modelPresets.cost', 'May cost extra')}
              </span>
            ) : null}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={disabled || !current}
            onClick={() => void apply()}
          >
            {t('components.native-chat.modelPresets.apply', 'Apply to chat')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
