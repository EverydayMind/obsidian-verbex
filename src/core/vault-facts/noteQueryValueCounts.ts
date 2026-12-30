import { noteProperty } from './noteProperty'
import type { QueryArgs } from './noteQueryArgs'
import { firstTotalsLine } from './noteQueryCrossGroupText'
import { frontmatter } from './noteQueryFacts'
import { noValue } from './noteQueryToolsText'
import { type Note, values } from './noteQueryValues'

export const VALUE_COUNT_MIN_NOTES = 4
const MAX_FIELDS = 3
const MAX_VALUES = 12
const FOLDERS = ['file.folder', 'file.top_folder']

export const isCountableField = (field: string) =>
  frontmatter(field) || FOLDERS.includes(field)

export type FieldValueCounts = {
  counts: [string, number][]
  noteValues: string[]
}

/** The paths of links that name a folder: notes of one name in two folders are two values. */
function linkPaths(note: Note, field: string): string[] {
  if (!frontmatter(field)) return []
  const raw = noteProperty(note, field)
  return (Array.isArray(raw) ? raw : [raw]).flatMap((one: unknown) =>
    typeof one === 'string'
      ? (/^\s*\[\[([^\]|#]*\/[^\]|#]*)/.exec(one)?.[1].trim() ?? [])
      : [],
  )
}

/** Value counts and per-note normalized value when the notes fall into a few groups. */
export function fieldValueCounts(
  notes: Note[],
  field: string,
): FieldValueCounts | undefined {
  const counts = new Map<string, number>()
  const links = new Map<string, string>()
  const noteValues: string[] = []
  for (const note of notes) {
    if (note.frontmatterKnown === false && frontmatter(field)) return undefined
    const found = values(note, field)
    if (found.length > 1 || found[0]?.object) return undefined
    const text = found[0]?.text.replace(/\s+/g, ' ') ?? noValue()
    if (text.length > 40 || /^\d{4}-\d{2}/.test(text)) return undefined
    for (const link of linkPaths(note, field)) {
      if ((links.get(text) ?? link) !== link) return undefined
      links.set(text, link)
    }
    counts.set(text, (counts.get(text) ?? 0) + 1)
    if (counts.size > MAX_VALUES) return undefined
    noteValues.push(text)
  }
  if (counts.size < 2 || counts.size * 3 > notes.length * 2) return undefined
  return {
    counts: [...counts].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'),
    ),
    noteValues,
  }
}

/** The number of notes for each value of a property, most first, or '' when
 * the notes do not fall into a few groups by it. */
function countsOf(notes: Note[], field: string): string {
  const found = fieldValueCounts(notes, field)
  return found
    ? found.counts.map(([value, count]) => `${value} ${count}`).join(' · ')
    : ''
}

/**
 * How many of all matching notes have each value of the listed properties. A
 * model that gets rows alone counts them by eye: of 29 rows it reported 13 or
 * 14 with a state that 15 of them have.
 */
export function valueCounts(
  notes: Note[],
  fields: string[],
  q: Pick<QueryArgs, 'group_by'>,
): string {
  if (q.group_by || notes.length < VALUE_COUNT_MIN_NOTES) return ''
  return fields
    .filter(isCountableField)
    .map((field) => ({ field, counts: countsOf(notes, field) }))
    .filter(({ counts }) => counts)
    .slice(0, MAX_FIELDS)
    .map(({ field, counts }) => firstTotalsLine(field, '', counts))
    .join('')
}
