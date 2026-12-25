import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type * as Os from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getSecretStore,
  _resetSecretStoreForTests,
  setSecretStore
} from '../../shared/secure-storage/secret-store'

const homeState = vi.hoisted(() => ({ dir: '' }))

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof Os>()
  return {
    ...actual,
    homedir: () => homeState.dir
  }
})

import { saveZcodePlanApiKey, getZcodePlanApiKeyPath } from '../zcode/zcode-plan-api-key-store'
import { saveOpenAiSpeechApiKey, getOpenAiKeyPath } from '../speech/openai-api-key-store'
import { createEncryptedApiKeyFileStore } from './encrypted-api-key-file-store'

function createStoreInstance() {
  return createEncryptedApiKeyFileStore({
    fileName: 'deepseek-api-key.enc',
    envelopePrefix: 'orca-deepseek-api-key:v1:',
    providerLabel: 'DeepSeek',
    logScope: 'deepseek'
  })
}

describe('createEncryptedApiKeyFileStore sealing invariants', () => {
  beforeEach(() => {
    homeState.dir = mkdtempSync(join(tmpdir(), 'orca-key-store-'))
    setSecretStore({
      isEncryptionAvailable: () => true,
      encryptString: (plaintext) => Buffer.from(`sealed:${plaintext}`, 'utf8'),
      decryptString: (ciphertext) => {
        const text = ciphertext.toString('utf8')
        if (!text.startsWith('sealed:')) {
          throw new Error('foreign ciphertext')
        }
        return text.slice('sealed:'.length)
      },
      describeProtectionGap: () => null
    })
  })

  afterEach(() => {
    _resetSecretStoreForTests()
    vi.restoreAllMocks()
    rmSync(homeState.dir, { recursive: true, force: true })
  })

  it('refuses unprotected writes and preserves unreadable bytes even after a cached save', async () => {
    const store = createStoreInstance()
    const backend = getSecretStore()
    for (const [path, save, foreign] of [
      [store.envelopeFile().path, store.save, 'orca-deepseek-api-key:v1:encrypted:YmFk'],
      [getZcodePlanApiKeyPath(), saveZcodePlanApiKey, 'orca-zcode-plan-api-key:v1:encrypted:YmFk'],
      [getOpenAiKeyPath(), saveOpenAiSpeechApiKey, 'v10broken']
    ] as const) {
      setSecretStore({ ...backend, isEncryptionAvailable: () => false })
      await expect(save('test-key')).rejects.toThrow('encryption unavailable')
      expect(existsSync(path)).toBe(false)
      setSecretStore(backend)
      await save('test-key')
      writeFileSync(path, foreign)
      await expect(save('replacement')).rejects.toThrow('could not be decrypted')
      expect(readFileSync(path, 'utf8')).toBe(foreign)
    }
  })

  it('rejects a concurrent foreign reseal before publishing', async () => {
    const store = createStoreInstance()
    const path = store.envelopeFile().path
    await store.save('initial')
    const backend = getSecretStore()
    const foreign = 'orca-deepseek-api-key:v1:encrypted:YmFk'
    setSecretStore({
      ...backend,
      encryptString: (key) => {
        writeFileSync(path, foreign)
        return backend.encryptString(key)
      }
    })
    await expect(store.save('replacement')).rejects.toThrow('changed during save')
    expect(readFileSync(path, 'utf8')).toBe(foreign)
  })

  it('reads a legacy plaintext envelope and seals its replacement', async () => {
    const store = createStoreInstance()
    await store.save('initial')
    writeFileSync(store.envelopeFile().path, 'orca-deepseek-api-key:v1:plaintext:b2xk')
    expect(await store.read()).toBe('old')
    await store.save('new')
    expect(await store.protection()).toBe('sealed')
    expect(await store.read()).toBe('new')
  })
})
