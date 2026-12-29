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

/** Models drop spaces and Markdown marks when they quote. */
export const bare = (text: string): string =>
  text.replace(/[\s*_`"'“”‘’|>#\-·[\]]/g, '')

const MIN_QUOTE = 4
const MIN_SOURCE_QUOTE = 6
const MAX_WHY = 200
const MAX_SOURCE_QUOTE = 300

export function holdsQuote(text: string, quote: string): boolean {
  const wanted = bare(quote)
  return wanted.length >= MIN_SOURCE_QUOTE && bare(text).includes(wanted)
}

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
