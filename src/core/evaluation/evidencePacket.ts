import { estimateTokens } from '../../utils/llm/estimateTokens'
import { Bm25Index } from '../rag/bm25'
import type { DocumentProjection } from '../rag/documentSources/types'

export type Excerpt = {
  source_id: string
  text: string
  source: {
    path: string
    page?: number
    pageEnd?: number
    sectionNumber?: number
    section: string[]
    startLine: number
    endLine: number
  }
}
export type EvidencePacket = {
  excerpts: Excerpt[]
  search: (query: string, seen: readonly Excerpt[], limit?: number) => Excerpt[]
  budget: number
}
export const evidenceBudget = (inputBudget: number) =>
  Math.max(2000, Math.min(12000, Math.floor(inputBudget / 4)))

export function quoteMatches(quote: string, text: string) {
  const normalize = (s: string) => s.replace(/\s/g, '').normalize('NFC')
  const needle = normalize(quote)
  return needle.length > 0 && normalize(text).includes(needle)
}

export function evidencePacket(
  projections: readonly DocumentProjection[],
  inputBudget: number,
  criterion: string,
  criteriaExcerpts: readonly string[] = [],
  guidance = '',
): EvidencePacket {
  const budget = evidenceBudget(inputBudget)
  const candidates = projections.flatMap(({ path, chunks, pageMode }) =>
    chunks.flatMap((c) => {
      const { page, pageEnd, breadcrumb, startLine, endLine } = c
      const source = {
        path,
        ...(pageMode === 'layout'
          ? { page, pageEnd }
          : { sectionNumber: page }),
        section: breadcrumb,
        startLine,
        endLine,
      }
      if (!c.text.trim()) return []
      // Keep oversized chunks searchable in separate windows, including their tail.
      const room = budget - estimateTokens(JSON.stringify(source)) - 32
      if (room < 3) return []
      const size = Math.floor(room / 2.5)
      const parts = []
      const chars = Array.from(c.text)
      const step =
        estimateTokens(JSON.stringify(c.text)) <= room ? chars.length : size
      for (let i = 0; i < chars.length; i += step)
        parts.push({ source, text: chars.slice(i, i + step).join('') })
      return parts
    }),
  )
  const index = new Bm25Index(candidates.map((c) => c.text))
  const key = (item: Omit<Excerpt, 'source_id'>) =>
    JSON.stringify([item.source, item.text])
  function rank(
    query: string,
    seen: readonly Excerpt[],
    limit: number,
    initial = false,
  ) {
    const used = new Set(seen.map(key))
    const order = new Set(index.search(query).map((r) => r.index))
    if (initial) candidates.forEach((_, i) => order.add(i))
    const added: Excerpt[] = []
    for (const i of order) {
      const item = candidates[i]
      if (used.has(key(item))) continue
      const excerpt = {
        ...item,
        source_id: `E${seen.length + added.length + 1}`,
      }
      const cost = estimateTokens(JSON.stringify(excerpt)) + 1
      if (cost > limit) continue
      added.push(excerpt)
      used.add(key(item))
      limit -= cost
      if (limit < 1) break
    }
    return added
  }
  return {
    budget,
    excerpts: rank(
      [criterion, ...criteriaExcerpts, guidance].join('\n'),
      [],
      budget,
      true,
    ),
    search: (query, seen, limit = budget) =>
      rank(query, seen, Math.min(limit, budget)),
  }
}
