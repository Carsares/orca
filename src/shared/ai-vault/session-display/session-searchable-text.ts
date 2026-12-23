import type { AiVaultSession } from '../contracts/ai-vault-types'
import type { ComposedSearchQuery } from '../../quick-open/quick-open-path-search'
import { sessionPreviewSearchText } from './ai-vault-session-display'
type SearchableSessionText = { readonly lower: string; composed?: string }

// Session objects are replaced, never mutated, so the folded text can live as long as the object.
// Building it costs a few KB per session; rebuilding it per keystroke over thousands of sessions janks typing.
const searchableTextBySession = new WeakMap<AiVaultSession, SearchableSessionText>()

export function sessionSearchableText(session: AiVaultSession): SearchableSessionText {
  let searchable = searchableTextBySession.get(session)
  if (searchable === undefined) {
    const lower = [
      session.title,
      session.sessionId,
      session.structuredSession?.sessionId,
      session.agent,
      session.branch,
      session.model,
      session.cwd,
      session.filePath,
      sessionPreviewSearchText(session)
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    searchable = { lower }
    searchableTextBySession.set(session, searchable)
  }
  return searchable
}

// Composes lazily so ASCII queries and plain hits never pay for NFC; the result is cached with the folded text.
export function searchableMatchesTerm(
  text: SearchableSessionText,
  term: ComposedSearchQuery
): boolean {
  if (text.lower.includes(term.lower)) {
    return true
  }
  if (term.composed === null) {
    return false
  }
  text.composed ??= text.lower.normalize('NFC')
  if (text.composed === text.lower && term.composed === term.lower) {
    return false
  }
  return text.composed.includes(term.composed)
}
