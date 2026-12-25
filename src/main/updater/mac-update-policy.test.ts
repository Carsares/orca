import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { MacUpdatePolicy } from './mac-update-policy'

let dir: string
vi.mock('electron', () => ({ app: { isPackaged: true, getAppPath: () => dir } }))

it('blocks packaged Mac updates until official metadata is verified', async () => {
  dir = mkdtempSync(join(tmpdir(), 'orca-update-policy-'))
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const type = Object.getOwnPropertyDescriptor(process, 'type')
  try {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    Object.defineProperty(process, 'type', { value: 'browser', configurable: true })
    for (const [metadata, allowed] of [
      [null, false],
      ['{', false],
      ['{"name":"orca-personal"}', false],
      ['{"name":"orca","orcaPersonalMac":true}', false],
      ['{"name":"orca","orcaPersonalMac":false}', false],
      ['{"name":"orca"}', true]
    ] as const) {
      if (metadata !== null) {
        writeFileSync(join(dir, 'package.json'), metadata)
      }
      const policy = new MacUpdatePolicy()
      let initialized = false
      policy.whenAllowed(() => {
        initialized = true
      })
      expect(policy.blocked).toBe(true)
      expect(initialized).toBe(false)
      expect(await policy.allowed()).toBe(allowed)
      expect(policy.blocked).toBe(!allowed)
      expect(initialized).toBe(allowed)
    }
  } finally {
    Object.defineProperty(process, 'platform', platform)
    if (type) {
      Object.defineProperty(process, 'type', type)
    } else {
      Reflect.deleteProperty(process, 'type')
    }
    rmSync(dir, { recursive: true, force: true })
  }
})
