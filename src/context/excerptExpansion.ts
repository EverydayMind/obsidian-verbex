import { App } from 'obsidian'

import { isTablePath } from '../core/rag/documentSources/textFiles'
import { SourceTextReader } from '../core/rag/sourceTextReader'
import { L } from '../i18n/modelText'
import { yieldToWindow } from '../platform/runtime'
import { estimateTokens } from '../utils/llm/estimateTokens'

import type { ContextItem } from './ContextBuilder'
import { fileNameTermScore } from './fileNameTerms'
import { FORMAT_SOURCE_NOTICE } from './formatSourceNotice'
import type { IndexedTables } from './indexedTables'
import { longLineExcerpt } from './longLineExcerpt'
import { frontmatterProperties } from './noteProperties'
import { prepareExcerpt, sourceExcerptWithLines } from './sourceExcerpt'
import { onePerTable } from './tableExcerpt'
import { expandTables } from './tableExpansion'

/** Excerpt length and room for a cut table, tried until one fits the budget.
 * A whole table of about ten rows is worth more than other lines. */
const SIZES = [
  [600, { chars: 1_200, only: false }],
  [300, { chars: 1_200, only: false }],
  [600, { chars: 900, only: true }],
  [600, undefined],
] as const

function isSearch(item: ContextItem): boolean {
  return !['mentioned', 'current_note', 'wiki'].includes(item.source)
}

function shownLines(
  item: ContextItem,
  text: string,
  query: string,
): ReadonlySet<number> | null {
  if (!item.locator) return null
  const { startLine, endLine } = item.locator
  const content = text
    .split('\n')
    .slice(startLine - 1, endLine)
    .join('\n')
  const excerpt = sourceExcerptWithLines(content, query, 600, startLine)
  const normalize = (value: string) =>
    value.replace(/\r\n/g, '\n').replace(/offsets \d+-\d+/g, 'offsets')
  if (normalize(excerpt.text) !== normalize(item.snippet)) return null
  const current = text.replace(/\r\n/g, '\n').split('\n')
  for (const window of item.snippet.replace(/\r\n/g, '\n').split('\n…\n')) {
    const match = /^\[L(\d+)-\d+; [^\]]+\]\n([\s\S]*)$/.exec(window)
    if (!match) return null
    if (
      match[2]
        .split('\n')
        .some((line, index) => line !== current[+match[1] - 1 + index])
    )
      return null
  }
  return excerpt.lines
}

export async function expandContextItems(
  app: App,
  items: ContextItem[],
  query: string,
  totalBudget: number,
  searchBudget: number,
  tables: IndexedTables = { all: [], ranked: [] },
): Promise<ContextItem[]> {
  const result = onePerTable(items).map((item) => ({ ...item }))
  const included = result.filter((item) => item.included_in_context)
  const cost = (item: ContextItem) =>
    estimateTokens(
      item.snippet + (item.formatSource ? '\n' + FORMAT_SOURCE_NOTICE() : ''),
    )
  let total = included.reduce((n, item) => n + cost(item), 0)
  let search = included.filter(isSearch).reduce((n, item) => n + cost(item), 0)
  const reader = new SourceTextReader(app)
  const cache = new Map<string, ReturnType<SourceTextReader['read']>>()
  const read = (path: string) => {
    const known = cache.get(path)
    if (known) return known
    const pending = reader.read(path)
    cache.set(path, pending)
    return pending
  }
  const semantic = included
    .filter((item) => item.source === 'semantic' && !item.formatSource)
    .sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity))
  const lexical = included
    .filter((item) => item.source === 'bm25' && !item.formatSource)
    .sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity))
  const seen = new Set<string>()
  const candidates: ContextItem[] = []
  for (let i = 0; i < Math.max(semantic.length, lexical.length); i++) {
    for (const item of [semantic[i], lexical[i]]) {
      if (!item || (item.source === 'semantic' && seen.has(item.path))) continue
      if (item.source === 'semantic') seen.add(item.path)
      candidates.push(item)
    }
  }
  const nameScore = fileNameTermScore(query)
  candidates.sort((a, b) => nameScore(b.path) - nameScore(a.path))
  const take = (text: string, replaced = '') => {
    const extra = estimateTokens(text) - estimateTokens(replaced)
    if (total + extra > totalBudget || search + extra > searchBudget)
      return false
    total += extra
    search += extra
    return true
  }
  const moveOut = (item: ContextItem) => {
    const { exclusionReason } = item
    const size = cost(item)
    Object.assign(item, {
      included_in_context: false,
      exclusionReason: 'final_fit',
    })
    total -= size
    search -= size
    return () => {
      Object.assign(item, { included_in_context: true, exclusionReason })
      total += size
      search += size
    }
  }
  result.push(
    ...(await expandTables(included, candidates, tables, query, read, {
      take,
      moveOut,
    })),
  )
  let lastPause = performance.now()
  for (const item of candidates) {
    if (performance.now() - lastPause >= 8) {
      await yieldToWindow()
      lastPause = performance.now()
    }
    if (isTablePath(item.path) || !item.included_in_context) continue
    try {
      const source = await read(item.path)
      if (!source || item.needsOcr) continue
      const inLongLine = longLineExcerpt(source.text, item.path, query, 600)
      if (inLongLine) {
        if (take(inLongLine, item.snippet)) item.expandedSnippet = inLongLine
        continue
      }
      const shown = new Set<number>()
      if (item.source === 'semantic') {
        const parts = semantic
          .filter((candidate) => candidate.path === item.path)
          .map((part) => shownLines(part, source.text, query))
        if (parts.some((lines) => !lines)) continue
        for (const lines of parts)
          for (const line of lines ?? []) shown.add(line)
      }
      const excerpt = prepareExcerpt(source.text, query)
      for (const [chars, cut] of SIZES) {
        // A keyword excerpt is replaced, so its own lines must stay in it.
        if (cut?.only && item.source !== 'semantic') continue
        const more = excerpt(chars, 1, shown, cut).text
        if (!more) continue
        const expanded =
          item.source === 'semantic'
            ? `${item.snippet}\n…\n${L({
                ko: '같은 노트의 다른 부분:',
                en: 'Other parts of the same note:',
              })}\n${more}`
            : more
        if (!take(expanded, item.snippet)) continue
        item.expandedSnippet = expanded
        break
      }
    } catch {
      /* Optional enhancement must not disrupt retrieval. */
    }
  }
  const propertyPaths = new Set<string>()
  for (const item of included) {
    if (
      !item.included_in_context ||
      !['semantic', 'bm25', 'wikilink', 'backlink', 'tag', 'wiki'].includes(
        item.source,
      ) ||
      !item.path.toLowerCase().endsWith('.md') ||
      propertyPaths.has(item.path)
    )
      continue
    propertyPaths.add(item.path)
    try {
      const source = await read(item.path)
      if (!source || source.kind !== 'markdown') continue
      const properties = frontmatterProperties(source.text)
      if (!properties.length) continue
      const extra = estimateTokens(
        L({ ko: '  속성: ', en: '  Properties: ' }) +
          properties.map(([key, value]) => `${key}: ${value}`).join(' · '),
      )
      const inSearch = isSearch(item)
      if (
        total + extra > totalBudget ||
        (inSearch && search + extra > searchBudget)
      )
        continue
      item.properties = properties
      total += extra
      if (inSearch) search += extra
    } catch {
      /* Optional enhancement must not disrupt retrieval. */
    }
  }
  return result
}
