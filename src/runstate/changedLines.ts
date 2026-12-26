/** Lines of a text as a person counts them. */
export type LineRange = { from: number; to: number }

/**
 * Where the new text stands after a save. Undefined for a new file and when text was only
 * taken out.
 */
export function changedLines(
  before: string | null | undefined,
  after: string | null | undefined,
): LineRange | undefined {
  if (typeof before !== 'string' || typeof after !== 'string') return undefined
  const [old, now] = [before, after].map((text) =>
    text.replace(/^\uFEFF/, '').split(/\r?\n/),
  )
  const shorter = Math.min(old.length, now.length)
  let from = 0
  while (from < shorter && now[from] === old[from]) from++
  let same = 0
  while (
    same < shorter - from &&
    now[now.length - 1 - same] === old[old.length - 1 - same]
  )
    same++
  let to = now.length - 1 - same
  // Text put before a line that begins alike: its own first line counts, not that one.
  if (from + same === old.length)
    while (from > 0 && from <= to && now[from - 1] === now[to]) {
      from--
      to--
    }
  while (from <= to && !now[from].trim()) from++
  while (from <= to && !now[to].trim()) to--
  return from <= to ? { from: from + 1, to: to + 1 } : undefined
}
