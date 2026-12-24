import { prepareSimpleSearch } from 'obsidian'

import { tokenize } from '../core/rag/bm25'

const SNIPPET_LENGTH = 240
const WINDOW_LENGTH = 160
const MAX_CANDIDATES_PER_TERM = 200
const MAX_SCORED_TERMS = 256

function splitsSurrogatePair(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return false
  const prev = text.charCodeAt(offset - 1)
  const next = text.charCodeAt(offset)
  return prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff
}

function sliceSnippet(text: string, anchor: number, leadIn: number): string {
  let start = Math.max(0, anchor - leadIn)
  let end = Math.min(start + SNIPPET_LENGTH, text.length)
  if (splitsSurrogatePair(text, start)) start--
  if (splitsSurrogatePair(text, end)) end++
  return text.slice(start, end)
}

function minMatchOffset(
  matches: readonly (readonly [number, number])[],
): number {
  let min = matches[0][0]
  for (let i = 1; i < matches.length; i++) {
    if (matches[i][0] < min) min = matches[i][0]
  }
  return min
}

function firstFallbackOffset(lower: string, terms: string[]): number {
  for (const term of terms) {
    const index = lower.indexOf(term)
    if (index >= 0) return index
  }
  return 0
}

function firstMatchOffset(text: string, query: string): number {
  if (typeof prepareSimpleSearch === 'function') {
    const result = prepareSimpleSearch(query)(text)
    if (result && result.matches.length > 0) {
      return minMatchOffset(result.matches)
    }
  }
  return firstFallbackOffset(
    text.toLowerCase(),
    query.toLowerCase().split(/\s+/).filter(Boolean),
  )
}

/**
 * Build a snippet centered on the query's first match. Match offsets come from
 * Obsidian's own `prepareSimpleSearch` (the same matcher its UI search uses),
 * which handles multi-term queries and diacritics; a plain first-term `indexOf`
 * is used when that API is unavailable (older host / test env).
 */
export function buildSnippet(content: string, query: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim()
  if (!normalized) {
    return ''
  }
  return sliceSnippet(normalized, firstMatchOffset(normalized, query), 80)
}

function selectTerms(
  rankedTerms: string[],
  termFreq?: Record<string, number>,
): string[] {
  if (rankedTerms.length <= MAX_SCORED_TERMS) return rankedTerms
  if (!termFreq) return rankedTerms.slice(0, MAX_SCORED_TERMS)
  const selected: string[] = []
  for (const term of rankedTerms) {
    if (
      Object.prototype.hasOwnProperty.call(termFreq, term) &&
      termFreq[term] > 0
    ) {
      selected.push(term)
      if (selected.length === MAX_SCORED_TERMS) break
    }
  }
  return selected
}

/**
 * The earliest place from which a window holds the most different terms. A
 * term is inside every window that starts in a short range before it, so
 * adding up these ranges scores all windows in one pass over the text.
 */
function bestMatchPosition(lower: string, terms: string[]): number {
  const n = lower.length
  if (n === 0 || terms.length === 0) return -1
  const diff = new Int32Array(n + 1)
  const isCandidate = new Uint8Array(n)
  let anyCandidate = false

  for (const term of terms) {
    const slack = WINDOW_LENGTH - term.length
    let rangeStart = -1
    let rangeEnd = -1
    let count = 0
    for (
      let found = lower.indexOf(term, 0);
      found >= 0;
      found = lower.indexOf(term, found + 1)
    ) {
      if (count < MAX_CANDIDATES_PER_TERM) {
        isCandidate[found] = 1
        anyCandidate = true
        count++
      }
      if (slack >= 0) {
        const start = found > slack ? found - slack : 0
        if (rangeStart < 0) {
          rangeStart = start
          rangeEnd = found
        } else if (start <= rangeEnd + 1) {
          rangeEnd = found
        } else {
          diff[rangeStart] += 1
          diff[rangeEnd + 1] -= 1
          rangeStart = start
          rangeEnd = found
        }
      } else if (count >= MAX_CANDIDATES_PER_TERM) {
        // Terms longer than the window never score; only candidate offsets matter.
        break
      }
    }
    if (rangeStart >= 0) {
      diff[rangeStart] += 1
      diff[rangeEnd + 1] -= 1
    }
  }

  if (!anyCandidate) return -1
  let score = 0
  let best = -1
  let bestScore = 0
  for (let i = 0; i < n; i++) {
    score += diff[i]
    if (isCandidate[i] && score > bestScore) {
      best = i
      bestScore = score
    }
  }
  return best
}

/**
 * Excerpts for one search: the query is prepared once for all its documents.
 * A pasted text can have thousands of terms; each document then uses the
 * rarest of those it contains.
 */
export function prepareSearchSnippet(
  query: string,
  documentFrequency?: (term: string) => number,
): (content: string, termFreq?: Record<string, number>) => string {
  const simpleSearch =
    typeof prepareSimpleSearch === 'function'
      ? prepareSimpleSearch(query)
      : null
  const fallbackTerms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const terms = [...new Set(tokenize(query).filter((term) => term.length >= 2))]
  const rankedTerms =
    terms.length > MAX_SCORED_TERMS && documentFrequency
      ? terms
          .map((term, index) => ({
            term,
            df: documentFrequency(term),
            index,
          }))
          .sort((a, b) => a.df - b.df || a.index - b.index)
          .map((entry) => entry.term)
      : terms

  return (content: string, termFreq?: Record<string, number>): string => {
    const text = content.replace(/\s+/g, ' ').trim()
    if (!text) return ''
    if (simpleSearch) {
      const match = simpleSearch(text)
      if (match && match.matches.length > 0) {
        return sliceSnippet(text, minMatchOffset(match.matches), 80)
      }
    }
    const lower = text.toLowerCase()
    const activeTerms = selectTerms(rankedTerms, termFreq)
    const best = bestMatchPosition(lower, activeTerms)
    if (best < 0) {
      return sliceSnippet(text, firstFallbackOffset(lower, fallbackTerms), 80)
    }
    return sliceSnippet(text, best, 40)
  }
}
