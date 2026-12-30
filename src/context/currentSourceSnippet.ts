import { tokenize } from '../core/rag/bm25'
import {
  parseHeadings,
  sectionEndLine,
  splitLines,
} from '../core/tools/noteSlicing'
import { estimateTokens } from '../utils/llm/estimateTokens'

import { boundSourceText, prepareExcerpt } from './sourceExcerpt'

function budgetedExcerpt(
  content: string,
  query: string,
  budget: number,
): string {
  const excerpt = prepareExcerpt(content, query)
  for (let chars = 2400; chars >= 120; chars = Math.floor(chars * 0.75)) {
    const text = excerpt(chars).text
    if (estimateTokens(text) <= budget) return text
  }
  return ''
}

export function currentSourceSnippet(
  content: string,
  query: string,
  mode: string,
  tokenBudget: number,
): { snippet: string; whole: boolean } {
  if (mode !== 'snippet' && estimateTokens(content) <= tokenBudget)
    return { snippet: content, whole: true }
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
  const snippet =
    estimateTokens(header) <= tokenBudget
      ? header + budgetedExcerpt(content, query, available)
      : boundSourceText(notice, tokenBudget)
  return { snippet, whole: false }
}
