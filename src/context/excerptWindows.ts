/** Offsets of one source line, or of a slice of an overlong line. */
export type ExcerptLine = { start: number; end: number }

type ScoredLine = { index: number; score: number; hit: number }

/**
 * Lines with a query term, most terms first; `hit` is where the first one is.
 * Every line is read once, however many terms there are: a pasted text as a
 * question has thousands of them.
 */
export function scoreLines(lines: string[], terms: string[]): ScoredLine[] {
  const byFirstChar = new Map<number, number[]>()
  terms.forEach((term, id) => {
    const code = term.charCodeAt(0)
    const ids = byFirstChar.get(code)
    if (ids) ids.push(id)
    else byFirstChar.set(code, [id])
  })
  const countedIn = new Int32Array(terms.length).fill(-1)
  return lines
    .map((line, index) => {
      const lower = line.toLowerCase()
      let score = 0
      let hit = 0
      for (let at = 0; at < lower.length; at++) {
        for (const id of byFirstChar.get(lower.charCodeAt(at)) ?? []) {
          if (countedIn[id] === index || !lower.startsWith(terms[id], at))
            continue
          countedIn[id] = index
          if (!score) hit = at
          score++
        }
      }
      return { index, score, hit }
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
}

/** Up to three of the best lines that are not shown yet, kept apart. */
export function chooseLines(
  scored: ScoredLine[],
  baseLine: number,
  shown: ReadonlySet<number> | undefined,
): ScoredLine[] {
  const chosen: ScoredLine[] = []
  for (const row of scored) {
    if (shown?.has(row.index + baseLine)) continue
    if (chosen.every((other) => Math.abs(other.index - row.index) > 4))
      chosen.push(row)
    if (chosen.length === 3) break
  }
  return chosen
}

export function fillBlankGaps(
  selected: Map<number, ExcerptLine>,
  lines: string[],
  baseLine: number,
  shown: ReadonlySet<number> | undefined,
  add: (indices: number[]) => boolean,
): void {
  const indices = [...selected.keys()].sort((a, b) => a - b)
  for (let i = 1; i < indices.length; i++) {
    const gap = Array.from(
      { length: indices[i] - indices[i - 1] - 1 },
      (_, n) => indices[i - 1] + n + 1,
    )
    if (
      gap.every(
        (index) => !lines[index].trim() && !shown?.has(index + baseLine),
      )
    )
      add(gap)
  }
}

export function splitsSurrogatePair(
  content: string,
  position: number,
): boolean {
  return (
    position > 0 &&
    position < content.length &&
    /[\uD800-\uDBFF]/.test(content[position - 1]) &&
    /[\uDC00-\uDFFF]/.test(content[position])
  )
}

export function addExcerptSlice(
  content: string,
  line: string,
  offset: number,
  index: number,
  hit: number,
  maxChars: number,
  selected: Map<number, ExcerptLine>,
  fits: (candidate: Map<number, ExcerptLine>) => boolean,
): Map<number, ExcerptLine> | null {
  if (selected.has(index)) return null
  for (let length = Math.min(line.length, maxChars); length > 0; length--) {
    let start =
      offset +
      Math.min(Math.max(0, hit - Math.floor(length / 4)), line.length - length)
    let end = start + length
    if (splitsSurrogatePair(content, start)) start--
    if (splitsSurrogatePair(content, end)) end++
    const candidate = new Map(selected).set(index, { start, end })
    if (fits(candidate)) return candidate
  }
  return null
}

/** Maps each row of a Markdown table with a separator row to its header line. */
export function tableHeaders(lines: string[]): Map<number, number> {
  const headers = new Map<number, number>()
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i])) continue
    const first = i
    while (i + 1 < lines.length && /^\s*\|/.test(lines[i + 1])) i++
    if (/^\s*\|?[\s:|-]+\|\s*$/.test(lines[first + 1] ?? '')) {
      for (let row = first; row <= i; row++) headers.set(row, first)
    }
  }
  return headers
}

/**
 * Adds the missing rows of tables that are only partly visible, as long as the
 * text stays within the limit. A cut table is read as if it were complete.
 * With `only`, the result holds the tables with a visible row and no other line.
 */
export function completeTables(input: {
  content: string
  lines: string[]
  offsets: number[]
  headers: Map<number, number>
  selected: Map<number, ExcerptLine>
  baseLine: number
  shown?: ReadonlySet<number>
  maxChars: number
  only?: boolean
}): Map<number, ExcerptLine> {
  const { lines, offsets, baseLine, shown } = input
  const visible = input.selected
  let selected = input.only ? new Map<number, ExcerptLine>() : visible
  const tables = new Map<number, number[]>()
  for (const [row, first] of input.headers) {
    const rows = tables.get(first)
    if (rows) rows.push(row)
    else tables.set(first, [row])
  }
  for (const [first, rows] of tables) {
    const unread = rows.filter((row) => !shown?.has(row + baseLine))
    const missing = unread.filter((row) => !visible.has(row))
    if (missing.length === rows.length) continue
    if (!(input.only ? unread : missing).length) continue
    const candidate = new Map(selected)
    for (const row of [first, first + 1, ...unread])
      if (!candidate.has(row))
        candidate.set(row, {
          start: offsets[row],
          end: offsets[row] + lines[row].length,
        })
    if (
      formatWindows(input.content, candidate, baseLine).length <= input.maxChars
    )
      selected = candidate
  }
  return selected
}

/** Joins selected adjacent lines into windows. */
function excerptWindows(
  selected: Map<number, ExcerptLine>,
  baseLine: number,
): { start: number; end: number; first: number; last: number }[] {
  const windows: { start: number; end: number; first: number; last: number }[] =
    []
  for (const [index, line] of [...selected].sort((a, b) => a[0] - b[0])) {
    const prior = windows.at(-1)
    if (
      prior &&
      prior.last === index + baseLine - 1 &&
      prior.end + 1 === line.start
    ) {
      prior.end = line.end
      prior.last++
    } else {
      windows.push({
        start: line.start,
        end: line.end,
        first: index + baseLine,
        last: index + baseLine,
      })
    }
  }
  return windows
}

/** Labelled windows; every body is the exact slice the label names. */
export function formatWindows(
  content: string,
  selected: Map<number, ExcerptLine>,
  baseLine: number,
): string {
  return excerptWindows(selected, baseLine)
    .map(
      ({ start, end, first, last }) =>
        `[L${first}-${last}; ${baseLine > 1 ? 'chunk ' : ''}offsets ${start}-${end}]\n${content.slice(start, end)}`,
    )
    .join('\n…\n')
}
