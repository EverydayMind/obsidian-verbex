import { fmValue } from '../tools/propertyMatch'

import type { QueryArgs } from './noteQueryArgs'
import { frontmatter } from './noteQueryFacts'
import * as text from './noteQueryFieldSummaryText'
import { type Note, isBlankValue } from './noteQueryValues'
import { validTaskDate } from './taskDueDate'

const SAMPLE_LIMIT = 5
const MAX_VALUE_CHARS = 60

function isFieldEmpty(raw: unknown): boolean {
  if (isBlankValue(raw)) return true
  if (typeof raw === 'string') return !raw.trim()
  if (Array.isArray(raw)) return raw.every(isFieldEmpty)
  return false
}

export function isRealIsoDate(raw: unknown): boolean {
  if (typeof raw === 'string') return validTaskDate(raw.trim())
  return raw instanceof Date && !Number.isNaN(raw.getTime())
}

function formatOtherValue(raw: unknown): string {
  const s =
    typeof raw === 'string'
      ? raw.trim().replace(/\s+/g, ' ')
      : typeof raw === 'number' || typeof raw === 'boolean'
        ? String(raw)
        : raw instanceof Date
          ? Number.isNaN(raw.getTime())
            ? 'Invalid Date'
            : raw.toISOString()
          : (JSON.stringify(raw) ?? String(raw))
  return s.length > MAX_VALUE_CHARS ? `${s.slice(0, MAX_VALUE_CHARS - 1)}…` : s
}

function formatSample(items: string[]): string {
  if (!items.length) return ''
  const shown = items.slice(0, SAMPLE_LIMIT).join(', ')
  return items.length > SAMPLE_LIMIT
    ? `${shown}${text.andMore(items.length - SAMPLE_LIMIT)}`
    : shown
}

/** Empty-value and YYYY-MM-DD shape counts for caller-listed frontmatter fields. */
export function fieldValueFacts(
  notes: Note[],
  q: Pick<QueryArgs, 'fields' | 'offset'>,
): string {
  if (!notes.length || !q.fields.length || q.offset !== 0) return ''
  if (notes.some((n) => n.frontmatterKnown === false)) return ''
  const seen = new Set<string>()
  const lines: string[] = []
  for (const field of q.fields) {
    const key = field.toLowerCase()
    if (seen.has(key) || !frontmatter(field)) continue
    seen.add(key)
    let validDates = 0
    const other: string[] = []
    const empty: string[] = []
    for (const note of notes) {
      const raw = fmValue(note.frontmatter, field)
      if (isFieldEmpty(raw)) {
        empty.push(note.path)
      } else if (isRealIsoDate(raw)) {
        validDates++
      } else {
        other.push(`${note.path}=${formatOtherValue(raw)}`)
      }
    }
    if (validDates * 2 >= notes.length) {
      lines.push(
        text.dateFieldLine(
          field,
          validDates,
          other.length,
          formatSample(other),
          empty.length,
          formatSample(empty),
        ),
      )
    } else if (empty.length > 0) {
      lines.push(text.emptyFieldLine(field, empty.length, formatSample(empty)))
    }
  }
  return lines.join('')
}
