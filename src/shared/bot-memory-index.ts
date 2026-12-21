/** Lines of MEMORY.md a session loads at start; the rest stays on disk for the bot to read. */
export const BOT_MEMORY_INDEX_LINE_CAP = 200

/** The lines of MEMORY.md a session loads, and how many past the cap it leaves on disk. */
export function loadedBotMemoryLines(
  text: string,
  cap = BOT_MEMORY_INDEX_LINE_CAP
): { lines: string[]; omitted: number } {
  const lines = text.trimEnd().split(/\r?\n/)
  return { lines: lines.slice(0, cap), omitted: Math.max(0, lines.length - cap) }
}

/** How a notice says the lines past the cap it did not load. */
export function botMemoryOmittedNote(omitted: number): string {
  return `(${omitted} more ${omitted === 1 ? 'line' : 'lines'} in MEMORY.md not loaded)`
}

/** Counted as the session loader counts them, so the gauge matches what the bot sees. */
export function countBotMemoryLines(text: string): number {
  const trimmed = text.trimEnd()
  if (trimmed === '') {
    return 0
  }
  let count = 1
  for (let lf = trimmed.indexOf('\n'); lf !== -1; lf = trimmed.indexOf('\n', lf + 1)) {
    count++
  }
  return count
}
