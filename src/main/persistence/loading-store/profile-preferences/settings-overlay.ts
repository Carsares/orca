import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseSettingsOverlay } from '../../../../shared/settings/portable-settings'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'

export type SettingsOverlay = Awaited<ReturnType<typeof loadSettingsOverlay>>

export async function loadSettingsOverlay() {
  try {
    const path = join(homedir(), '.orca', 'settings.json')
    const info = await stat(path)
    if (!info.isFile() || info.size > 1024 * 1024) {
      return undefined
    }
    const overlay = parseSettingsOverlay(await readFile(path, 'utf8'))
    const keys = Object.keys(overlay)
    if (!keys.length) {
      return undefined
    }
    const cache = new WeakMap<GlobalSettings, GlobalSettings>()
    return {
      apply(base: GlobalSettings) {
        let view = cache.get(base)
        if (!view) {
          view = { ...base, ...overlay }
          cache.set(base, view)
        }
        return view
      },
      writable(updates: Partial<GlobalSettings>) {
        const patch = { ...updates }
        for (const key of keys) {
          Reflect.deleteProperty(patch, key)
        }
        return patch
      }
    }
  } catch {
    return undefined
  }
}
