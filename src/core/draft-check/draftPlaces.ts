import type { ChatStepResult } from '../llm/chatStep'

import type { DraftCheckKind } from './draftCheckKinds'
import { REPORT_PLACES } from './draftCheckRequest'

export type DraftPlace = {
  kind: DraftCheckKind
  /** Lines of the draft that hold the quoted text, from 1. */
  lines: number[]
  /** What was quoted, without spaces and marks. */
  quote: string
  why: string
  /** Only when the quote stands in the sources. */
  source?: { name: string; text: string }
  /** Named when the question was first asked, not after lines were taken out. */
  first?: boolean
}

const BARE_MARKS = /[\s*_`"'“”‘’|>#\-·[\]]/g
const BARE_MARK = /[\s*_`"'“”‘’|>#\-·[\]]/

/** Models drop spaces and Markdown marks when they quote. */
export const bare = (text: string): string => text.replace(BARE_MARKS, '')

const MIN_QUOTE = 4
const MIN_SOURCE_QUOTE = 6
const MAX_WHY = 200
const MAX_SOURCE_QUOTE = 300
export const MAX_LINE_CHARS = 600
const EXCERPT_CONTEXT_SIZES = [120, 240, 400]

export function holdsQuote(text: string, quote: string): boolean {
  const wanted = bare(quote)
  return wanted.length >= MIN_SOURCE_QUOTE && bare(text).includes(wanted)
}

/** Drops the ellipsis appended when `parsePlaces` clipped a long source quote. */
export const unclippedSourceQuote = (text: string): string =>
  text.length > MAX_SOURCE_QUOTE && text.endsWith('…')
    ? text.slice(0, -1)
    : text

/** Every line that a stretch of text runs over, wherever it stands. */
function linesOf(quote: string, lines: readonly string[]): number[] {
  const ends: number[] = []
  let text = ''
  for (const line of lines) ends.push((text += line).length)
  const found = new Set<number>()
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1))
    for (const [index, end] of ends.entries())
      if (
        lines[index] &&
        end > at &&
        end - lines[index].length < at + quote.length
      )
        found.add(index + 1)
  return [...found].sort((a, b) => a - b)
}

/** The places the reviewer named, or undefined when the reply has no usable list. */
export function parsePlaces(
  reply: Pick<ChatStepResult, 'text' | 'toolCalls' | 'finishReason'>,
  kind: DraftCheckKind,
  draft: string,
  sources: string,
): DraftPlace[] | undefined {
  const calls = reply.toolCalls.filter(
    (call) => call.function.name === REPORT_PLACES,
  )
  if (reply.finishReason === 'length' || calls.length > 1) return undefined
  let listed: unknown
  try {
    // Some replies write the list as text instead of calling the tool.
    listed = (
      JSON.parse(calls[0]?.function.arguments ?? reply.text) as {
        places?: unknown
      }
    )?.places
  } catch {
    return undefined
  }
  if (!Array.isArray(listed)) return undefined
  const lines = draft.split(/\r?\n/).map(bare)
  return listed.flatMap((item: unknown): DraftPlace[] => {
    if (!item || typeof item !== 'object') return []
    const place = item as Record<string, unknown>
    const field = (name: string) =>
      typeof place[name] === 'string' ? place[name] : ''
    // Listed, and found while giving the reason to be right. A comparison has
    // to be called one that fails: a right number named as wrong gets changed.
    if (
      kind === 'comparison'
        ? field('wrong') !== 'comparison'
        : place.wrong === false || /^(false|none)$/i.test(field('wrong'))
    )
      return []
    const quote = bare(field('text').replace(/[.…]+\s*$/, ''))
    if (quote.length < MIN_QUOTE) return []
    const at = linesOf(quote, lines)
    if (!at.length) return []
    return [
      {
        kind,
        lines: at,
        quote,
        why: oneLine(field('why'), MAX_WHY),
        ...(holdsQuote(sources, field('source_text'))
          ? {
              source: {
                name: oneLine(field('source'), MAX_WHY),
                text: oneLine(field('source_text'), MAX_SOURCE_QUOTE),
              },
            }
          : {}),
      },
    ]
  })
}

const oneLine = (text: string, max: number): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max)}…` : line
}

/** The same place named twice is one place. */
export function distinctPlaces(places: readonly DraftPlace[]): DraftPlace[] {
  const seen = new Set<string>()
  return places.filter((place) => {
    const key = `${place.kind}:${place.lines.join()}:${place.quote}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function withoutLines(draft: string, lines: readonly number[]): string {
  const removed = new Set(lines)
  return draft
    .split(/\r?\n/)
    .map((line, index) => (removed.has(index + 1) ? '' : line))
    .join('\n')
}

const isHighSurrogate = (text: string, index: number): boolean => {
  const code = text.charCodeAt(index)
  return code >= 0xd800 && code <= 0xdbff
}

const isLowSurrogate = (text: string, index: number): boolean => {
  const code = text.charCodeAt(index)
  return code >= 0xdc00 && code <= 0xdfff
}

function mapBareSpan(
  line: string,
  bareFrom: number,
  bareTo: number,
): { start: number; end: number } | undefined {
  let count = 0
  let start = -1
  for (let i = 0; i < line.length; i++) {
    if (BARE_MARK.test(line[i])) continue
    if (count === bareFrom) start = i
    count++
    if (count === bareTo) return { start, end: i + 1 }
  }
  return undefined
}

/** Maps a stripped (`bare`) quote back to its UTF-16 range inside `lineNumber`. */
export function quoteSpanInLine(
  draftLines: readonly string[],
  lineNumber: number,
  quote: string,
): { start: number; end: number } | undefined {
  const targetIndex = lineNumber - 1
  if (targetIndex < 0 || targetIndex >= draftLines.length || !quote)
    return undefined
  const bareLines = draftLines.map(bare)
  let lineStart = 0
  for (let i = 0; i < targetIndex; i++) lineStart += bareLines[i].length
  const lineEnd = lineStart + bareLines[targetIndex].length
  const fullBare = bareLines.join('')
  for (
    let at = fullBare.indexOf(quote);
    at >= 0;
    at = fullBare.indexOf(quote, at + 1)
  ) {
    if (lineEnd > at && lineStart < at + quote.length) {
      const bareFrom = Math.max(0, at - lineStart)
      const bareTo = Math.min(
        bareLines[targetIndex].length,
        at + quote.length - lineStart,
      )
      if (bareTo > bareFrom)
        return mapBareSpan(draftLines[targetIndex], bareFrom, bareTo)
    }
  }
  return undefined
}

function safeWindow(text: string, from: number, to: number): string {
  let start = Math.max(0, from)
  let end = Math.min(text.length, to)
  if (
    start > 0 &&
    start < end &&
    isLowSurrogate(text, start) &&
    isHighSurrogate(text, start - 1)
  )
    start += 1
  if (
    end > start &&
    end < text.length &&
    isHighSurrogate(text, end - 1) &&
    isLowSurrogate(text, end)
  )
    end -= 1
  return text.slice(start, end)
}

function windowAround(
  line: string,
  start: number,
  end: number,
  size: number,
): string {
  const need = size - (end - start)
  if (need <= 0) return safeWindow(line, start, start + size)
  const before = Math.floor(need / 2)
  let from = start - before
  let to = end + (need - before)
  if (from < 0) {
    to = Math.min(line.length, to - from)
    from = 0
  }
  if (to > line.length) {
    from = Math.max(0, from - (to - line.length))
    to = line.length
  }
  return safeWindow(line, from, to)
}

/**
 * Exact contiguous substring of a long line holding the quoted text, without
 * ellipses or split surrogate pairs, expanded when needed so it occurs once
 * in `draft` if possible within `max` characters.
 */
export function lineExcerpt(
  draft: string,
  lineNumber: number,
  quote: string,
  max = MAX_LINE_CHARS,
): string {
  const draftLines = draft.split(/\r?\n/)
  const line = draftLines[lineNumber - 1] ?? ''
  if (line.length <= max) return line
  const span = quoteSpanInLine(draftLines, lineNumber, quote)
  if (!span) return safeWindow(line, 0, max)
  let { start, end } = span
  if (
    start > 0 &&
    isLowSurrogate(line, start) &&
    isHighSurrogate(line, start - 1)
  )
    start -= 1
  if (
    end > start &&
    end < line.length &&
    isHighSurrogate(line, end - 1) &&
    isLowSurrogate(line, end)
  )
    end += 1
  if (end - start >= max) return safeWindow(line, start, start + max)
  const unique = (part: string) => {
    const at = draft.indexOf(part)
    return at >= 0 && !draft.includes(part, at + 1)
  }
  const spanLen = end - start
  const sizes = [...EXCERPT_CONTEXT_SIZES.map((extra) => spanLen + extra), max]
    .map((size) => Math.min(size, max))
    .filter((size, i, list) => i === 0 || size > list[i - 1])
  let best = ''
  for (const size of sizes) {
    best = windowAround(line, start, end, size)
    if (unique(best)) return best
  }
  const rightBound = Math.min(line.length, start + max)
  const leftAligned = safeWindow(
    line,
    Math.max(0, rightBound - max),
    rightBound,
  )
  if (unique(leftAligned)) return leftAligned
  const leftBound = Math.max(0, end - max)
  const rightAligned = safeWindow(
    line,
    leftBound,
    Math.min(line.length, leftBound + max),
  )
  if (unique(rightAligned)) return rightAligned
  return best
}
