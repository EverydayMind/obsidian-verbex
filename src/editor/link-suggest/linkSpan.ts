import { stripKoreanParticle } from '../../core/rag/bm25'

import type { TypedRun, TypedWord } from './typedRun'

export type AliasSafetyResult =
  | { safe: true }
  | { safe: false; reason: 'forbidden_chars' }

export type CandidateSpan = {
  from: number
  to: number
  text: string
  matchedBy: 'selection' | 'title' | 'body' | 'run'
  trailingParticle: string
}

export type SelectionRangeInput = {
  from: number
  to: number
  text: string
}

const FORBIDDEN_ALIAS_CHAR_RE = /[|[\]\\`\r\n]/

export function normalizeMatchText(text: string): string {
  return text.normalize('NFC').toLowerCase()
}

export function checkAliasSafety(text: string): AliasSafetyResult {
  if (FORBIDDEN_ALIAS_CHAR_RE.test(text)) {
    return { safe: false, reason: 'forbidden_chars' }
  }
  return { safe: true }
}

function splitNameTokens(normalizedName: string): string[] {
  return normalizedName.match(/[\p{L}\p{N}]+/gu) ?? []
}

function matchesNormalizedNames(
  token: string,
  normalizedNames: readonly string[],
  nameTokenSets: readonly Set<string>[],
): boolean {
  if (!token) return false
  if (Array.from(token).length < 2) {
    return nameTokenSets.some((set) => set.has(token))
  }
  return normalizedNames.some((name) => name.includes(token))
}

function computeStrippedOriginalLength(wordText: string): {
  strippedNfc: string
  keptLength: number
} {
  const nfc = wordText.normalize('NFC')
  const strippedNfc = stripKoreanParticle(nfc)
  if (strippedNfc === nfc) {
    return { strippedNfc, keptLength: wordText.length }
  }
  if (nfc === wordText) {
    return { strippedNfc, keptLength: strippedNfc.length }
  }
  // Handle NFD inputs accurately so document offsets stay exact.
  for (let len = wordText.length - 1; len > 0; len -= 1) {
    if (wordText.slice(0, len).normalize('NFC') === strippedNfc) {
      return { strippedNfc, keptLength: len }
    }
  }
  return { strippedNfc, keptLength: wordText.length }
}

type WordHit = {
  rawHit: boolean
  strippedHit: boolean
  keptLength: number
  form: string
}

function sliceSpanFromHits(
  run: TypedRun,
  words: readonly TypedWord[],
  hits: readonly WordHit[],
  matchedBy: 'title' | 'body',
): CandidateSpan | null {
  let last = -1
  for (let i = hits.length - 1; i >= 0; i -= 1) {
    if (hits[i].rawHit || hits[i].strippedHit) {
      last = i
      break
    }
  }
  if (last < 0) return null

  // Walk back from the last hit; stop before a hit whose matched form repeats
  // one already inside the span, so separate occurrences of the same name do
  // not swallow the unmatched words between them.
  const seenForms = new Set<string>([hits[last].form])
  let first = last
  for (let i = last - 1; i >= 0; i -= 1) {
    const hit = hits[i]
    if (!hit.rawHit && !hit.strippedHit) continue
    if (seenForms.has(hit.form)) break
    seenForms.add(hit.form)
    first = i
  }

  const firstWord = words[first]
  const lastWord = words[last]
  const lastHit = hits[last]

  // Only leave a trailing Korean particle outside the link when the final word
  // did NOT match in its raw form and matched solely via particle stripping.
  const stripTrailing = !lastHit.rawHit && lastHit.strippedHit
  const from = firstWord.from
  const to = stripTrailing ? lastWord.from + lastHit.keptLength : lastWord.to
  const trailingParticle = stripTrailing
    ? lastWord.text.slice(lastHit.keptLength)
    : ''
  const text = run.text.slice(from - run.from, to - run.from)

  return {
    from,
    to,
    text,
    matchedBy,
    trailingParticle,
  }
}

export function resolveCandidateSpan(input: {
  run: TypedRun
  names: readonly string[]
  bodyText?: string | null
  selection?: SelectionRangeInput | null
}): CandidateSpan {
  if (input.selection) {
    return {
      from: input.selection.from,
      to: input.selection.to,
      text: input.selection.text,
      matchedBy: 'selection',
      trailingParticle: '',
    }
  }

  const { run } = input
  const words = run.words
  const normalizedNames = input.names
    .map((name) => normalizeMatchText(name).trim())
    .filter(Boolean)
  const nameTokenSets = normalizedNames.map(
    (name) => new Set(splitNameTokens(name)),
  )

  const titleHits: WordHit[] = words.map((word) => {
    const raw = normalizeMatchText(word.text)
    const rawHit = matchesNormalizedNames(raw, normalizedNames, nameTokenSets)
    if (rawHit) {
      return {
        rawHit: true,
        strippedHit: false,
        keptLength: word.text.length,
        form: raw,
      }
    }
    const { strippedNfc, keptLength } = computeStrippedOriginalLength(word.text)
    const stripped = normalizeMatchText(strippedNfc)
    const strippedHit =
      stripped !== raw &&
      Array.from(stripped).length >= 2 &&
      matchesNormalizedNames(stripped, normalizedNames, nameTokenSets)
    return { rawHit: false, strippedHit, keptLength, form: stripped }
  })

  const titleSpan = sliceSpanFromHits(run, words, titleHits, 'title')
  if (titleSpan) return titleSpan

  if (input.bodyText) {
    const normalizedBody = normalizeMatchText(input.bodyText)
    const bodyHits: WordHit[] = words.map((word) => {
      const raw = normalizeMatchText(word.text)
      const rawHit = Array.from(raw).length >= 2 && normalizedBody.includes(raw)
      if (rawHit) {
        return {
          rawHit: true,
          strippedHit: false,
          keptLength: word.text.length,
          form: raw,
        }
      }
      const { strippedNfc, keptLength } = computeStrippedOriginalLength(
        word.text,
      )
      const stripped = normalizeMatchText(strippedNfc)
      const strippedHit =
        stripped !== raw &&
        Array.from(stripped).length >= 2 &&
        normalizedBody.includes(stripped)
      return { rawHit: false, strippedHit, keptLength, form: stripped }
    })

    const bodySpan = sliceSpanFromHits(run, words, bodyHits, 'body')
    if (bodySpan) return bodySpan
  }

  return {
    from: run.from,
    to: run.to,
    text: run.text,
    matchedBy: 'run',
    trailingParticle: '',
  }
}
