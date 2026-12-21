import type { BotMemoryLine } from '../../shared/bot-memory-lines'
/** Lines a bot's removals are remembered for; the oldest goes first. */
const REMOVALS_KEPT = 256
/** Null: not known yet, so a turn end takes everything in the file as new. `version` counts the
 *  record's changes; `writers` holds the last one each chat made ('' for any other writer);
 *  `removedAt` the version each line (see removalKey) was last taken out by a change. */
export type Recorded = {
  text: string | null
  settled: Promise<unknown>
  version: number
  writers: Map<string, number>
  removedAt: Map<string, number>
}

export const unknownRecord = (text: string | null): Recorded => ({
  text,
  settled: Promise.resolve(),
  version: 0,
  writers: new Map(),
  removedAt: new Map()
})

/** A line as written, spacing aside: a copy read before its removal holds it so, where a fact
 *  written again since (dated anew, say) differs. */
export const removalKey = (line: string, exact = false): string =>
  exact ? `exact:${line}` : `words:${line.replace(/\s+/g, ' ').trim()}`

/** The record as `text`, a new version written by `writer`. */
export function commit(entry: Recorded, text: string | null, writer: string): void {
  entry.text = text
  entry.version += 1
  entry.writers.set(writer, entry.version)
}

/** Notes `lines` as taken out at the record's version. */
export function noteRemoved(
  { removedAt, version }: Recorded,
  lines: readonly BotMemoryLine[],
  exact: boolean
): void {
  for (const { line } of lines) {
    const key = removalKey(line, exact)
    removedAt.delete(key)
    removedAt.set(key, version)
  }
  for (const key of removedAt.keys()) {
    if (removedAt.size <= REMOVALS_KEPT) {
      break
    }
    removedAt.delete(key)
  }
}
