import { fmValue } from '../tools/propertyMatch'

import type { QueryArgs } from './noteQueryArgs'
import { firstTotalsLine } from './noteQueryCrossGroupText'
import { frontmatter } from './noteQueryFacts'
import { noValue } from './noteQueryToolsText'
import { type Note, values } from './noteQueryValues'

const MIN_NOTES = 4
const MAX_FIELDS = 3
const MAX_VALUES = 12
const FOLDERS = ['file.folder', 'file.top_folder']

/** The path of a link that names a folder: notes of one name in two folders are two values. */
function linkPath(note: Note, field: string): string | undefined {
  const raw = fmValue(note.frontmatter, field)
  const one: unknown = Array.isArray(raw) ? raw[0] : raw
  if (typeof one !== 'string') return undefined
  return /^\s*\[\[([^\]|#]*\/[^\]|#]*)/.exec(one)?.[1].trim()
}

/** The number of notes for each value of a property, most first, or '' when
 * the notes do not fall into a few groups by it. */
function countsOf(notes: Note[], field: string): string {
  const counts = new Map<string, number>()
  const links = new Map<string, string>()
  for (const note of notes) {
    if (note.frontmatterKnown === false && frontmatter(field)) return ''
    const found = values(note, field)
    if (found.length > 1 || found[0]?.object) return ''
    const text = found[0]?.text.replace(/\s+/g, ' ') ?? noValue()
    if (text.length > 40 || /^\d{4}-\d{2}/.test(text)) return ''
    const link = linkPath(note, field)
    if (link && (links.get(text) ?? link) !== link) return ''
    if (link) links.set(text, link)
    counts.set(text, (counts.get(text) ?? 0) + 1)
    if (counts.size > MAX_VALUES) return ''
  }
  if (counts.size < 2 || counts.size * 3 > notes.length * 2) return ''
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))
    .map(([value, count]) => `${value} ${count}`)
    .join(' · ')
}

/**
 * How many of all matching notes have each value of the listed properties. A
 * model that gets rows alone counts them by eye: of 29 rows it reported 13 or
 * 14 with a state that 15 of them have.
 */
export function valueCounts(
  notes: Note[],
  fields: string[],
  q: QueryArgs,
): string {
  if (q.group_by || notes.length < MIN_NOTES) return ''
  return fields
    .filter((field) => frontmatter(field) || FOLDERS.includes(field))
    .map((field) => ({ field, counts: countsOf(notes, field) }))
    .filter(({ counts }) => counts)
    .slice(0, MAX_FIELDS)
    .map(({ field, counts }) => firstTotalsLine(field, '', counts))
    .join('')
}
