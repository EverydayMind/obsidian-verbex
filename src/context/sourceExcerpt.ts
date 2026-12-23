import { tokenize } from '../core/rag/bm25'
import {
  parseHeadings,
  sectionEndLine,
  splitLines,
} from '../core/tools/noteSlicing'
import { estimateTokens } from '../utils/llm/estimateTokens'

import {
  ExcerptLine,
  addExcerptSlice,
  bestLines,
  boundSourceText,
  completeTables,
  fillBlankGaps,
  formatWindows,
  tableHeaders,
} from './excerptWindows'

export { boundSourceText } from './excerptWindows'

/** Extract exact, non-overlapping source windows; offsets refer to original text. */
export function sourceExcerpt(
  content: string,
  query: string,
  maxChars: number,
  baseLine = 1,
  shownLines?: ReadonlySet<number>,
  table?: { chars: number; only?: boolean },
): string {
  return sourceExcerptWithLines(
    content,
    query,
    maxChars,
    baseLine,
    shownLines,
    table,
  ).text
}

export function sourceExcerptWithLines(
  content: string,
  query: string,
  maxChars: number,
  baseLine = 1,
  shownLines?: ReadonlySet<number>,
  table?: { chars: number; only?: boolean },
): { text: string; lines: ReadonlySet<number> } {
  const empty = { text: '', lines: new Set<number>() }
  if (!content.trim() || maxChars < 40) return empty
  const trimmed = content.trimEnd()
  if (!shownLines?.size && trimmed.length + 45 <= maxChars) {
    const last = trimmed.split('\n').length + baseLine - 1
    const result = `[L${baseLine}-${last}; ${baseLine > 1 ? 'chunk ' : ''}offsets 0-${trimmed.length}]\n${trimmed}`
    if (result.length <= maxChars)
      return {
        text: result,
        lines: new Set(
          Array.from({ length: last - baseLine + 1 }, (_, i) => i + baseLine),
        ),
      }
  }
  const terms = [...new Set(tokenize(query))]
  const lines = content.split('\n')
  const offsets: number[] = []
  let offset = 0
  for (const line of lines) {
    offsets.push(offset)
    offset += line.length + 1
  }
  const chosen = bestLines(lines, terms, baseLine, shownLines)
  const nothingNew = !chosen.length && !!shownLines?.size
  if (nothingNew && !table) return empty
  if (!chosen.length && !nothingNew) chosen.push({ index: 0, score: 0, hit: 0 })
  chosen.splice(Math.max(1, Math.min(3, Math.floor(maxChars / 120))))
  const headers = tableHeaders(lines)
  let selected = new Map<number, ExcerptLine>()
  const fits = (candidate: Map<number, ExcerptLine>): boolean =>
    formatWindows(content, candidate, baseLine).length <= maxChars
  const add = (indices: number[]): boolean => {
    const candidate = new Map(selected)
    for (const index of indices) {
      if (!candidate.has(index))
        candidate.set(index, {
          start: offsets[index],
          end: offsets[index] + lines[index].length,
        })
    }
    if (candidate.size === selected.size || !fits(candidate)) return false
    selected = candidate
    return true
  }
  const addLine = (index: number, hit: boolean): boolean => {
    if (shownLines?.has(index + baseLine)) return false
    const header = headers.get(index)
    if (header === undefined) return add([index])
    if (add([header, header + 1, index])) return true
    return hit && index > header + 1 ? add([index]) : false
  }
  const addSlice = (index: number, hit: number): boolean => {
    const candidate = addExcerptSlice(
      content,
      lines[index],
      offsets[index],
      index,
      hit,
      maxChars,
      selected,
      fits,
    )
    if (!candidate) return false
    selected = candidate
    return true
  }
  for (const row of chosen) {
    if (!addLine(row.index, true) && !/^\s*\|/.test(lines[row.index]))
      addSlice(row.index, row.hit)
  }
  if (!selected.size && chosen.length) addSlice(chosen[0].index, chosen[0].hit)
  for (let distance = 1; distance < lines.length; distance++) {
    let added = false
    for (const row of chosen) {
      for (const index of [row.index + distance, row.index - distance]) {
        if (index >= 0 && index < lines.length && addLine(index, false))
          added = true
      }
    }
    if (!added) break
  }
  fillBlankGaps(selected, lines, baseLine, shownLines, add)
  if (table)
    selected = completeTables({
      content,
      lines,
      offsets,
      headers,
      selected,
      baseLine,
      shown: shownLines,
      maxChars: maxChars + table.chars,
      only: table.only,
    })
  return {
    text: formatWindows(content, selected, baseLine),
    lines: new Set([...selected.keys()].map((index) => index + baseLine)),
  }
}

function budgetedExcerpt(
  content: string,
  query: string,
  budget: number,
): string {
  for (let chars = 2400; chars >= 120; chars = Math.floor(chars * 0.75)) {
    const text = sourceExcerpt(content, query, chars)
    if (estimateTokens(text) <= budget) return text
  }
  return ''
}

/** Outline and excerpts share one budget even for a partial question. */
export function currentSourceSnippet(
  content: string,
  query: string,
  mode: string,
  tokenBudget: number,
): string {
  if (mode !== 'snippet' && estimateTokens(content) <= tokenBudget)
    return content
  const lines = splitLines(content)
  const headings = parseHeadings(lines)
  const notice =
    '[Current note body omitted: partial excerpts only. Use note_outline/read_note_section/read_note_lines for additional ranges.]'
  const structure: string[] = []
  const ranked = headings
    .map((heading, index) => ({
      heading,
      index,
      score: tokenize(query).filter((term) =>
        heading.heading.toLowerCase().includes(term),
      ).length,
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
  const outlineBudget = Math.max(
    0,
    Math.floor(tokenBudget * 0.4) - estimateTokens(notice),
  )
  for (const { heading, index } of ranked.slice(0, 80)) {
    const end = sectionEndLine(headings, index, lines.length, true)
    const row = `- L${heading.line} ${'#'.repeat(heading.level)} ${heading.heading} — lines ${heading.line}-${end}`
    if (estimateTokens([...structure, row].join('\n')) > outlineBudget) continue
    structure.push(row)
  }
  const header = `${notice}\n## Current Note Structure\n${structure.join('\n')}\n## Query-Relevant Excerpt\n`
  const available = Math.max(0, tokenBudget - estimateTokens(header))
  return estimateTokens(header) <= tokenBudget
    ? header + budgetedExcerpt(content, query, available)
    : boundSourceText(notice, tokenBudget)
}
