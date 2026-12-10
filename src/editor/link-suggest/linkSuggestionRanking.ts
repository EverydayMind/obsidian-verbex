import {
  type CandidateSpan,
  type SelectionRangeInput,
  normalizeMatchText,
  resolveCandidateSpan,
} from './linkSpan'
import {
  containsWholeName,
  distinctiveMaxNames,
  extractNameGrams,
} from './noteTitleIndex'
import { type TypedRun, hasCjkChar } from './typedRun'

export type LinkSuggestionSignal = 'title' | 'keyword' | 'meaning'

export type RankedCandidateInput = {
  path: string
  score: number
}

export type NoteMetadataForRanking = {
  basename: string
  names: readonly string[]
}

export type RankedLinkSuggestion = {
  path: string
  title: string
  folder: string
  signals: LinkSuggestionSignal[]
  rrfScore: number
  gatePassed: boolean
  span: CandidateSpan
}

export type RankLinkSuggestionsInput = {
  mode: 'auto' | 'command'
  run: TypedRun
  selection?: SelectionRangeInput | null
  titleCandidates: readonly RankedCandidateInput[]
  keywordCandidates: readonly RankedCandidateInput[]
  meaningCandidates: readonly RankedCandidateInput[]
  isEligible: (path: string) => boolean
  getNoteInfo: (path: string) => NoteMetadataForRanking | null
  getGramNameCount: (gram: string) => number
  totalNameCount: number
  titleIndexReady?: boolean
  limit: number
  getBodyText?: (path: string) => string | null
}

const RRF_K = 60

function folderOfPath(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx < 0 ? '' : path.slice(0, idx)
}

export function passesAutoGate(input: {
  runText: string
  names: readonly string[]
  totalNameCount: number
  getGramNameCount: (gram: string) => number
  titleIndexReady?: boolean
}): boolean {
  const runNorm = normalizeMatchText(input.runText)
  const canEvaluateDistinctive =
    input.titleIndexReady !== false && input.totalNameCount > 0
  const runGrams = canEvaluateDistinctive
    ? extractNameGrams(input.runText)
    : null
  const uniqueThreshold = canEvaluateDistinctive
    ? distinctiveMaxNames(input.totalNameCount)
    : 0

  for (const rawName of input.names) {
    const nameNorm = normalizeMatchText(rawName).trim()
    if (!nameNorm) continue

    // Condition (a): whole title/alias appears verbatim in the run,
    // with minimum length 2 (CJK) or 3 (Latin).
    const compact = nameNorm.replace(/\s+/g, '')
    const minLen = hasCjkChar(compact) ? 2 : 3
    if (
      Array.from(compact).length >= minLen &&
      containsWholeName(runNorm, nameNorm)
    ) {
      return true
    }

    if (!canEvaluateDistinctive || !runGrams) continue

    // Condition (b): at least 2 unique grams of X appear in the run AND
    // cover at least 60% of X's unique grams.
    const xGrams = extractNameGrams(rawName)
    if (xGrams.size < 2) continue
    let uniqueTotal = 0
    let uniqueMatched = 0
    for (const gram of xGrams) {
      const df = Math.max(1, input.getGramNameCount(gram))
      if (df <= uniqueThreshold) {
        uniqueTotal += 1
        if (runGrams.has(gram)) {
          uniqueMatched += 1
        }
      }
    }
    if (
      uniqueTotal > 0 &&
      uniqueMatched >= 2 &&
      uniqueMatched / uniqueTotal >= 0.6
    ) {
      return true
    }
  }

  return false
}

function rankFilteredList(
  items: readonly RankedCandidateInput[],
  isEligible: (path: string) => boolean,
): Map<string, number> {
  const ranks = new Map<string, number>()
  let rank = 0
  for (const item of items) {
    if (ranks.has(item.path)) continue
    if (!isEligible(item.path)) continue
    rank += 1
    ranks.set(item.path, rank)
  }
  return ranks
}

export type RankLinkSuggestionsResult = {
  items: RankedLinkSuggestion[]
  /** Auto mode: every eligible path that passed the gate, before the limit cut. */
  gatedPaths: string[]
}

export function rankLinkSuggestions(
  input: RankLinkSuggestionsInput,
): RankedLinkSuggestion[] {
  return rankLinkSuggestionsDetailed(input).items
}

export function rankLinkSuggestionsDetailed(
  input: RankLinkSuggestionsInput,
): RankLinkSuggestionsResult {
  const empty: RankLinkSuggestionsResult = { items: [], gatedPaths: [] }
  const limit = Math.max(0, Math.floor(input.limit))
  if (limit === 0) return empty

  // Filter BEFORE ranking and truncating so excluded files never crowd out eligible notes.
  const titleRanks = rankFilteredList(input.titleCandidates, input.isEligible)
  const keywordRanks = rankFilteredList(
    input.keywordCandidates,
    input.isEligible,
  )
  const meaningRanks = rankFilteredList(
    input.meaningCandidates,
    input.isEligible,
  )

  const allPaths = new Set<string>([
    ...titleRanks.keys(),
    ...keywordRanks.keys(),
    ...meaningRanks.keys(),
  ])
  if (allPaths.size === 0) return empty

  const scored: {
    path: string
    title: string
    names: readonly string[]
    signals: LinkSuggestionSignal[]
    rrfScore: number
    gatePassed: boolean
  }[] = []

  for (const path of allPaths) {
    const info = input.getNoteInfo(path)
    if (!info) continue

    const tRank = titleRanks.get(path)
    const kRank = keywordRanks.get(path)
    const mRank = meaningRanks.get(path)
    const signals: LinkSuggestionSignal[] = []
    let rrfScore = 0
    if (tRank !== undefined) {
      signals.push('title')
      rrfScore += 1 / (RRF_K + tRank)
    }
    if (kRank !== undefined) {
      signals.push('keyword')
      rrfScore += 1 / (RRF_K + kRank)
    }
    if (mRank !== undefined) {
      signals.push('meaning')
      rrfScore += 1 / (RRF_K + mRank)
    }

    const gatePassed =
      input.mode === 'auto'
        ? passesAutoGate({
            runText: input.run.text,
            names: info.names,
            totalNameCount: input.totalNameCount,
            getGramNameCount: input.getGramNameCount,
            titleIndexReady: input.titleIndexReady,
          })
        : false

    scored.push({
      path,
      title: info.basename,
      names: info.names,
      signals,
      rrfScore,
      gatePassed,
    })
  }

  if (input.mode === 'auto') {
    const passed = scored
      .filter((item) => item.gatePassed)
      .sort((a, b) => b.rrfScore - a.rrfScore || a.path.localeCompare(b.path))
    if (passed.length === 0) return empty
    const gatedPaths = passed.map((item) => item.path)

    const others = scored
      .filter((item) => !item.gatePassed)
      .sort((a, b) => b.rrfScore - a.rrfScore || a.path.localeCompare(b.path))

    const top = [...passed, ...others].slice(0, limit)

    // Determine shared span from the primary gate-passing candidate's title hit.
    let sharedSpan: CandidateSpan | null = null
    const initialSpans = top.map((item) => {
      const span = resolveCandidateSpan({
        run: input.run,
        names: item.names,
      })
      if (item.gatePassed && !sharedSpan && span.matchedBy === 'title') {
        sharedSpan = span
      }
      return span
    })
    const fallbackSharedSpan: CandidateSpan = sharedSpan ?? {
      from: input.run.from,
      to: input.run.to,
      text: input.run.text,
      matchedBy: 'run',
      trailingParticle: '',
    }

    const items = top.map((item, idx) => {
      const ownSpan = initialSpans[idx]
      return {
        path: item.path,
        title: item.title,
        folder: folderOfPath(item.path),
        signals: item.signals,
        rrfScore: item.rrfScore,
        gatePassed: item.gatePassed,
        span: ownSpan.matchedBy === 'title' ? ownSpan : fallbackSharedSpan,
      }
    })
    return { items, gatedPaths }
  }

  // Command mode: no gate, top RRF candidates up to limit.
  const ordered = scored
    .sort((a, b) => b.rrfScore - a.rrfScore || a.path.localeCompare(b.path))
    .slice(0, limit)

  const items = ordered.map((item) => {
    const span = resolveCandidateSpan({
      run: input.run,
      names: item.names,
      bodyText: input.getBodyText?.(item.path) ?? null,
      selection: input.selection ?? null,
    })
    return {
      path: item.path,
      title: item.title,
      folder: folderOfPath(item.path),
      signals: item.signals,
      rrfScore: item.rrfScore,
      gatePassed: false,
      span,
    }
  })
  return { items, gatedPaths: [] }
}
