import { useAppStoreEntry } from '@/store/use-app-store-keys'

/** The server profile its latest page snapshot reports; null until then (Default). */
export function useServerBrowserPageProfileId(
  browserPageId: string,
  runtimeEnvironmentId?: string | null
): string | null {
  return useAppStoreEntry('remoteBrowserPageHandlesByPageId', browserPageId, (entry) =>
    runtimeEnvironmentId !== undefined && entry?.environmentId !== runtimeEnvironmentId
      ? null
      : (entry?.browserProfileId ?? null)
  )
}
