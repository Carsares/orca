import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import {
  browserBookmarkMutationSchema,
  browserBookmarkScopeSchema
} from '../../../shared/browser/bookmarks/browser-bookmarks'
import { getBrowserBookmarkStore } from '../../browser/bookmarks/browser-bookmark-profile'
import { isTrustedBrowserRenderer } from './browser-renderer-trust'

export function registerBrowserBookmarkHandlers(registrar: IpcHandleRegistrar): void {
  registrar.handle('browser:bookmarks:list', (event) => {
    if (!isTrustedBrowserRenderer(event.sender)) {
      throw new Error('Untrusted browser bookmark request')
    }
    return getBrowserBookmarkStore().list()
  })
  registrar.handle('browser:bookmarks:mutate', async (event, scope: unknown, mutation: unknown) => {
    if (!isTrustedBrowserRenderer(event.sender)) {
      throw new Error('Untrusted browser bookmark request')
    }
    const store = getBrowserBookmarkStore()
    const result = await store.mutate(
      browserBookmarkScopeSchema.parse(scope),
      browserBookmarkMutationSchema.parse(mutation)
    )
    if (result === 'saved') {
      const bookmarks = await store.list()
      if (!event.sender.isDestroyed()) {
        event.sender.send('browser:bookmarks:changed', bookmarks)
      }
    }
    return result
  })
}
