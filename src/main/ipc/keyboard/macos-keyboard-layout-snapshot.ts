import {
  authorizeNativeCache,
  invalidateNativeLayout,
  readNativeLayout
} from './macos-keyboard-layout-native'
import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  KeyboardLayoutKeyCharacters,
  KeyboardLayoutSnapshot
} from '../../../shared/keybindings/keyboard-layout-snapshot'

const HELPER_EXECUTABLE = 'orca-keyboard-layout'
const HELPER_TIMEOUT_MS = 1000
const MAX_HELPER_OUTPUT_BYTES = 64 * 1024

let snapshotEpoch = 0
let readInFlight: Promise<KeyboardLayoutSnapshot | null> | null = null

function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

export function parseKeyboardLayoutSnapshot(stdout: string): KeyboardLayoutSnapshot | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') {
    return null
  }
  const record = parsed as Record<string, unknown>
  if (!record.keyCharacters || typeof record.keyCharacters !== 'object') {
    return null
  }
  const keyCharacters: Record<string, KeyboardLayoutKeyCharacters> = {}
  for (const [code, value] of Object.entries(record.keyCharacters)) {
    if (!value || typeof value !== 'object') {
      continue
    }
    const characters = value as Record<string, unknown>
    keyCharacters[code] = {
      unmodified: optionalString(characters.unmodified),
      shifted: optionalString(characters.shifted)
    }
  }
  return {
    inputSourceId: optionalString(record.inputSourceId),
    layoutSourceId: optionalString(record.layoutSourceId),
    keyCharacters
  }
}

export function invalidateMacKeyboardLayoutSnapshot(): void {
  invalidateNativeLayout()
  snapshotEpoch += 1
}

export function setMacKeyboardLayoutSnapshotInvalidationSubscribed(subscribed: boolean): void {
  authorizeNativeCache(subscribed)
  snapshotEpoch += 1
}

export function readMacKeyboardLayoutSnapshot(): Promise<KeyboardLayoutSnapshot | null> {
  if (process.platform !== 'darwin') {
    return Promise.resolve(null)
  }
  const native = readNativeLayout()
  if (native) {
    return Promise.resolve(native)
  }
  // The Swift helper cannot validate the keyboard type between calls.
  if (readInFlight) {
    return readInFlight
  }
  const epoch = snapshotEpoch
  const helperPath = join(dirname(process.execPath), HELPER_EXECUTABLE)
  readInFlight = access(helperPath)
    .then(
      () => runHelper(helperPath),
      () => null
    )
    .then((snapshot) => (epoch === snapshotEpoch ? snapshot : null))
    .finally(() => {
      readInFlight = null
    })
  return readInFlight
}

export async function waitForMacKeyboardLayoutSnapshotIdle(): Promise<void> {
  while (readInFlight) {
    await readInFlight
  }
}

function runHelper(helperPath: string): Promise<KeyboardLayoutSnapshot | null> {
  return new Promise((resolve) => {
    execFile(
      helperPath,
      [],
      { timeout: HELPER_TIMEOUT_MS, maxBuffer: MAX_HELPER_OUTPUT_BYTES },
      (error, stdout) => {
        resolve(error ? null : parseKeyboardLayoutSnapshot(String(stdout).trim()))
      }
    )
  })
}
