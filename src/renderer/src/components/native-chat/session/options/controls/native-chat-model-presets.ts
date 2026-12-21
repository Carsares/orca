import { useMemo, useSyncExternalStore } from 'react'
import { z } from 'zod'
import {
  sessionOptionDispatchUnconfirmed,
  type SessionOptionDescriptor
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'

export const MODEL_PRESET_SLOTS = [1, 2, 3] as const
export type ModelPresetSlot = (typeof MODEL_PRESET_SLOTS)[number]
const schema = z.object({
  model: z.string().min(1),
  effort: z.string().min(1),
  speed: z.discriminatedUnion('id', [
    z.object({ id: z.literal('fastMode'), value: z.boolean() }),
    z.object({ id: z.literal('serviceTier'), value: z.string().min(1) })
  ])
})
export type NativeChatModelPreset = z.infer<typeof schema>
export function sameNativeChatModelPreset(
  left: NativeChatModelPreset | null | undefined,
  right: NativeChatModelPreset | null | undefined
): boolean {
  return Boolean(
    left &&
    right &&
    left.model === right.model &&
    left.effort === right.effort &&
    left.speed?.id === right.speed?.id &&
    left.speed?.value === right.speed?.value
  )
}
const presetsSchema = z.array(schema.nullable()).length(3)
const changedEvent = 'orca:model-presets-changed'
const storageKey = (scope: string): string => `orca.chat.sessionPresets.v1:${scope}`

function readStored(scope: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(scope))
  } catch {
    return null
  }
}

function parseStored(raw: string | null): (NativeChatModelPreset | null)[] {
  try {
    const parsed = presetsSchema.safeParse(raw ? JSON.parse(raw) : null)
    if (!parsed.success) {
      return [null, null, null]
    }
    return parsed.data.map((preset, index, presets) =>
      presets.findIndex((candidate) => sameNativeChatModelPreset(candidate, preset)) === index
        ? preset
        : null
    )
  } catch {
    return [null, null, null]
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(changedEvent, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(changedEvent, listener)
    window.removeEventListener('storage', listener)
  }
}

export function useNativeChatModelPresets(scope: string | undefined) {
  const raw = useSyncExternalStore(subscribe, () => (scope ? readStored(scope) : null))
  const presets = useMemo(() => parseStored(raw), [raw])
  const save = (slot: ModelPresetSlot, preset: NativeChatModelPreset | null): boolean => {
    if (!scope) {
      return false
    }
    try {
      const next = parseStored(readStored(scope)).map((entry) =>
        sameNativeChatModelPreset(entry, preset) ? null : entry
      )
      next[slot - 1] = preset
      window.localStorage.setItem(storageKey(scope), JSON.stringify(next))
      window.dispatchEvent(new Event(changedEvent))
      return true
    } catch {
      return false
    }
  }
  return { presets, save }
}

export function currentNativeChatModelPreset(
  snapshot: readonly SessionOptionDescriptor[]
): NativeChatModelPreset | null {
  const selected = (id: string) => {
    const option = snapshot.find((entry) => entry.id === id)
    return option &&
      !option.action &&
      option.valueSource !== 'unknown' &&
      !sessionOptionDispatchUnconfirmed(option) &&
      option.kind.type === 'select'
      ? option.kind.choices.find((choice) => choice.value === option.kind.currentValue)
      : undefined
  }
  const model = selected('model')
  if (!model || snapshot.some((row) => row.fallbackModel)) {
    return null
  }
  const effort = selected('effort')
  if (!effort) {
    return null
  }
  const speedOption = snapshot.find(
    (entry) => entry.id === 'serviceTier' || entry.id === 'fastMode'
  )
  let speed: NativeChatModelPreset['speed'] | undefined
  if (!speedOption) {
    return null
  }
  if (
    speedOption.action ||
    speedOption.valueSource === 'unknown' ||
    sessionOptionDispatchUnconfirmed(speedOption)
  ) {
    return null
  }
  if (speedOption.id === 'fastMode' && speedOption.kind.type === 'boolean') {
    speed = { id: 'fastMode', value: speedOption.kind.currentValue }
  } else if (speedOption.id === 'serviceTier') {
    const choice = selected('serviceTier')
    if (choice) {
      speed = { id: 'serviceTier', value: choice.value }
    }
  }
  if (!speed) {
    return null
  }
  return {
    model: model.value,
    effort: effort.value,
    speed
  }
}

export async function applyNativeChatModelPreset(
  preset: NativeChatModelPreset,
  read: () => readonly SessionOptionDescriptor[],
  write: (id: string, value: string | boolean) => Promise<boolean>
): Promise<boolean> {
  const picks = [
    ['model', preset.model],
    ['effort', preset.effort],
    [preset.speed.id, preset.speed.value]
  ] as const
  const matches = (rows: readonly SessionOptionDescriptor[], count: number) =>
    picks
      .slice(0, count)
      .every(([id, value]) =>
        rows.some(
          (row) =>
            row.id === id &&
            !row.fallbackModel &&
            row.kind.currentValue === value &&
            row.valueSource !== 'unknown'
        )
      )
  for (const [index, [id, value]] of picks.entries()) {
    const rows = read()
    const row = rows.find((entry) => entry.id === id)
    if (!row || row.action || row.fallbackModel || !matches(rows, index)) {
      return false
    }
    if (matches(rows, index + 1)) {
      continue
    }
    if (
      !row.settable ||
      (row.kind.type === 'select'
        ? !row.kind.choices.some((choice) => choice.value === value)
        : typeof value !== 'boolean') ||
      !(await write(id, value))
    ) {
      return false
    }
  }
  return sameNativeChatModelPreset(currentNativeChatModelPreset(read()), preset)
}
