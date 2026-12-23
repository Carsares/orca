const LEGACY_LOCAL_STORAGE_PREFIX = 'orca:nativeChatComposerDraft:v1:'

/** Remove unreleased legacy localStorage drafts. */
export function removeLegacyLocalStorageNativeChatComposerDrafts(): void {
  try {
    const keys: string[] = []
    for (let position = 0; position < localStorage.length; position += 1) {
      const key = localStorage.key(position)
      if (key?.startsWith(LEGACY_LOCAL_STORAGE_PREFIX)) {
        keys.push(key)
      }
    }
    for (const key of keys) {
      localStorage.removeItem(key)
    }
  } catch {
    // No localStorage: nothing was kept there either.
  }
}
