import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseSettingsOverlay } from '../../../../shared/settings/portable-settings'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'

export function loadSettingsOverlay() {
  try {
    const path = join(homedir(), '.orca', 'settings.json')
    const info = statSync(path)
    if (!info.isFile() || info.size > 1024 * 1024) {
      return undefined
    }
    const overlay = parseSettingsOverlay(readFileSync(path, 'utf8'))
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
