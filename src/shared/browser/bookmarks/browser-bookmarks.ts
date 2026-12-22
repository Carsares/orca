import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { redactKagiSessionToken } from '../navigation/browser-url'

const secretKeys = new Set([
  'auth',
  'authorization',
  'bearer',
  'apikey',
  'accesskey',
  'key',
  'secret',
  'clientsecret',
  'password',
  'passwd',
  'pwd',
  'session',
  'sessionid',
  'sid',
  'jwt',
  'code',
  'codeverifier',
  'sig',
  'signature',
  'awsaccesskeyid',
  'googleaccessid',
  'xamzcredential',
  'xgoogcredential',
  'xamzsignature',
  'xgoogsignature',
  'sharedaccesssignature',
  'oauthcode',
  'authorizationcode',
  'privatekey',
  'secretkey',
  'accesskeyid',
  'passphrase',
  'authcode',
  'samlresponse',
  'samlrequest',
  'credential',
  'xapikey',
  'securitytoken',
  'authkey',
  'clientkey',
  'hmac',
  'oauthverifier',
  'keypairid'
])

function containsBookmarkSecret(text: string): boolean {
  // Inspect encoded redirects and hash routes without rewriting the stored URL.
  for (let depth = 0; ; depth++) {
    for (const match of text.matchAll(/(?:^|[^a-z0-9_.-])([a-z0-9_.-]+)(?=\s*(?:\[\]?\s*)?=)/gi)) {
      const key = match[1].toLowerCase().replace(/[_.-]/g, '')
      if (key.endsWith('token') || secretKeys.has(key)) {
        return true
      }
    }
    if (
      /https?:\/\/[^/?#\s]*@|\bbearer[+\s]+\S|\b(?:gh[pousr]_|github_pat_|sk-(?:live-|proj-)?|AKIA)[\w-]{12,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+/i.test(
        text
      )
    ) {
      return true
    }
    if (!/%[\da-f]{2}/i.test(text)) {
      return false
    }
    if (depth === 3) {
      return true
    }
    text = text.replace(/%([\da-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
  }
}

export function normalizeBrowserBookmarkUrl(input: string): string | null {
  const url = URL.parse(input.trim())
  if (
    !url ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password
  ) {
    return null
  }
  const safe = redactKagiSessionToken(url.href)
  return containsBookmarkSecret(safe) ? null : safe
}

export const browserBookmarkScopeSchema = lazyZodSchema(() =>
  z.tuple([
    z
      .string()
      .max(512)
      .regex(/^(runtime|ssh):.+$/)
      .nullable(),
    z.string().min(1).max(512)
  ])
)
export type BrowserBookmarkScope = z.infer<typeof browserBookmarkScopeSchema>
export const browserBookmarkScopeKey = (scope: BrowserBookmarkScope): string =>
  JSON.stringify(scope)

export function parseBrowserBookmarkScopeKey(key: string): BrowserBookmarkScope | null {
  if (!key.startsWith('[')) {
    return null
  }
  try {
    const scope = browserBookmarkScopeSchema.safeParse(JSON.parse(key))
    return scope.success && browserBookmarkScopeKey(scope.data) === key ? scope.data : null
  } catch {
    return null
  }
}

function normalizeFields<T extends { url: string; title: string }>(
  fields: T,
  context: z.RefinementCtx
): T {
  const url = normalizeBrowserBookmarkUrl(fields.url)
  if (url === null) {
    context.addIssue({ code: 'custom', message: 'Invalid bookmark URL', path: ['url'] })
    return z.NEVER
  }
  const title = fields.title.trim()
  const tokens = URL.parse(fields.url)?.searchParams.getAll('token') ?? []
  const unsafe =
    containsBookmarkSecret(title) || tokens.some((token) => token && title.includes(token))
  return { ...fields, url, title: unsafe || !title ? url : title }
}

const fields = lazyZodSchema(() => z.object({ url: z.string(), title: z.string() }))
export const browserBookmarkFieldsSchema = lazyZodSchema(() =>
  fields.transform((value, ctx) => normalizeFields(value, ctx))
)
export const browserBookmarkSchema = lazyZodSchema(() =>
  fields.extend({ id: z.uuid() }).transform((value, ctx) => normalizeFields(value, ctx))
)
export type BrowserBookmark = z.infer<typeof browserBookmarkSchema>
export type BrowserBookmarks = Record<string, BrowserBookmark[]>

export const browserBookmarkMutationSchema = lazyZodSchema(() =>
  z
    .discriminatedUnion('kind', [
      fields.extend({ kind: z.literal('add') }),
      fields.extend({ id: z.uuid(), kind: z.literal('edit') }),
      z.object({ kind: z.literal('remove'), id: z.uuid() })
    ])
    .transform((mutation, context) =>
      mutation.kind === 'remove' ? mutation : normalizeFields(mutation, context)
    )
)
export type BrowserBookmarkMutation = z.infer<typeof browserBookmarkMutationSchema>
export type BrowserBookmarkMutationResult = 'saved' | 'duplicate' | 'missing'

export type BrowserBookmarksApi = {
  list: () => Promise<BrowserBookmarks>
  mutate: (
    scope: BrowserBookmarkScope,
    mutation: BrowserBookmarkMutation
  ) => Promise<BrowserBookmarkMutationResult>
  onChanged: (callback: (bookmarks: BrowserBookmarks) => void) => () => void
}
