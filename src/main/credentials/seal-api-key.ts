import { readFile } from 'node:fs/promises'
import { getSecretStore } from '../../shared/secure-storage/secret-store'

export async function sealApiKey(
  path: string,
  label: string,
  key: string,
  openExisting: (raw: Buffer) => string | Promise<string | null>,
  options: { requireKeychain?: boolean; encryptElectronSync?: () => Promise<Buffer> } = {}
): Promise<{ sealed: Buffer; shouldPublish: () => Promise<boolean> }> {
  const store = getSecretStore()
  const sealing = store.describeSealing?.()
  const protectedStore = sealing
    ? sealing.kind === 'os-keychain' || (!options.requireKeychain && sealing.kind === 'host-key')
    : store.describeProtectionGap() === null
  if (
    !store.isEncryptionAvailable(options.encryptElectronSync ? 'electron-sync' : undefined) ||
    store.mockKeychain?.() ||
    !protectedStore
  ) {
    const refusal = store.asyncProtection ? ` ${store.asyncProtection.describeRefusal()}` : ''
    throw new Error(
      `Secure encryption unavailable. Unlock the keychain before saving the ${label} API key.${refusal}`
    )
  }
  // Check disk even when a previous read is cached under a different signing identity.
  const existing = await readExisting(path)
  if (existing) {
    try {
      if (!(await openExisting(existing))?.trim()) {
        throw new Error('Empty API key')
      }
    } catch {
      throw new Error(
        `Existing ${label} API key could not be decrypted. Restore keychain access or explicitly clear the key before replacing it.`
      )
    }
  }
  const sealed = options.encryptElectronSync
    ? await options.encryptElectronSync()
    : store.encryptString(key)
  if (!sealed.length || sealed.equals(Buffer.from(key))) {
    throw new Error(`${label} API key could not be encrypted`)
  }
  return {
    sealed,
    shouldPublish: async () => {
      const current = await readExisting(path)
      if (current ? !existing?.equals(current) : existing !== null) {
        throw new Error(`${label} API key changed during save. Retry after checking the saved key.`)
      }
      return true
    }
  }
}

async function readExisting(path: string): Promise<Buffer | null> {
  return readFile(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  })
}
