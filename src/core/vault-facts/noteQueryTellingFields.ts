import type { QueryArgs } from './noteQueryArgs'
import { displayFields } from './noteQueryFacts'
import { type Note, values } from './noteQueryValues'

const MAX_FIELDS = 2
const MAX_VALUES = 4
const NOT_A_STATE = /^(?:tags?|alias(?:es)?|cssclass(?:es)?|position)$/i

/** Number of distinct short values, or 0 when the property does not sort the
 * notes into a few groups. */
function groupCount(notes: Note[], field: string): number {
  const seen = new Set<string>()
  let filled = 0
  for (const note of notes) {
    const found = values(note, field)
    if (!found.length) continue
    const { text, object } = found[0]
    if (found.length > 1 || object || text.length > 20) return 0
    if (/^\d{4}-\d{2}|^\d+(?:\.\d+)?$/.test(text)) return 0
    filled++
    seen.add(text)
    if (seen.size > MAX_VALUES) return 0
  }
  return filled * 10 >= notes.length * 9 && seen.size * 2 <= notes.length
    ? seen.size
    : 0
}

/**
 * Properties the caller did not ask for, but that split the matching notes into
 * a few groups, such as status=done|planned. Without them a list sorted by date
 * reads as if every row were the same kind of note.
 */
export function tellingFields(notes: Note[], q: QueryArgs): string[] {
  if (q.fields.length || q.group_by || notes.length < 4) return []
  const known = new Set(
    [...displayFields(q), ...q.where.map((c) => c.field)].map((f) =>
      f.toLowerCase(),
    ),
  )
  const names = new Map<string, string>()
  for (const note of notes)
    for (const key of Object.keys(note.frontmatter)) {
      const name = key.toLowerCase()
      if (!known.has(name) && !names.has(name) && !NOT_A_STATE.test(key))
        names.set(name, key)
    }
  return [...names.values()]
    .map((field) => ({ field, groups: groupCount(notes, field) }))
    .filter(({ groups }) => groups > 1)
    .sort((a, b) => a.groups - b.groups)
    .slice(0, MAX_FIELDS)
    .map(({ field }) => field)
}
