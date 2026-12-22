import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { macUpdatesBlocked } from './mac-update-policy'

let dir: string
vi.mock('electron', () => ({ app: { isPackaged: true, getAppPath: () => dir } }))

it('only admits official Mac package metadata, including after personal builds lose the build environment', () => {
  dir = mkdtempSync(join(tmpdir(), 'orca-update-policy-'))
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  try {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    const path = join(dir, 'package.json')
    expect(macUpdatesBlocked()).toBe(true)
    writeFileSync(path, '{"name":"orca-personal"}')
    expect(macUpdatesBlocked()).toBe(true)
    writeFileSync(path, '{"name":"orca","orcaPersonalMac":true}')
    expect(macUpdatesBlocked()).toBe(true)
    writeFileSync(path, '{"name":"orca"}')
    expect(macUpdatesBlocked()).toBe(false)
  } finally {
    Object.defineProperty(process, 'platform', platform)
    rmSync(dir, { recursive: true, force: true })
  }
})
