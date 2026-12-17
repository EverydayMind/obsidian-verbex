import { parseYaml } from 'obsidian'

import type { QueryArgs } from './noteQueryArgs'
import { frontmatter } from './noteQueryFacts'
import * as text from './noteQueryFrontmatterFallbackText'
import * as modelText from './noteQueryToolsText'
import type { Note } from './noteQueryValues'

export function parseFallback(content: string): {
  frontmatterKnown: boolean
  frontmatter: Record<string, unknown>
  bodyOffset: number
} {
  const empty = { frontmatterKnown: true, frontmatter: {}, bodyOffset: 0 }
  const start = content.charCodeAt(0) === 0xfeff ? 1 : 0
  const opening = /^---[\t ]*\r?\n/.exec(content.slice(start))
  if (!opening) return empty
  const bodyStart = start + opening[0].length
  const closing = /(?:^|\n)---[\t ]*(?:\r?\n|$)/.exec(content.slice(bodyStart))
  if (!closing) return empty
  try {
    const value: unknown = parseYaml(
      content.slice(
        bodyStart,
        bodyStart + closing.index + (closing[0].startsWith('\n') ? 1 : 0),
      ),
    )
    if (value != null && (typeof value !== 'object' || Array.isArray(value)))
      throw new Error('Invalid frontmatter')
    return {
      frontmatterKnown: true,
      frontmatter: (value ?? {}) as Record<string, unknown>,
      bodyOffset: bodyStart + closing.index + closing[0].length,
    }
  } catch {
    return { ...empty, frontmatterKnown: false }
  }
}

export function queryFields(q: QueryArgs): string[] {
  return [
    ...q.where.map((c) => c.field),
    q.sort_by,
    q.group_by,
    q.split_by,
    ...q.fields,
    q.numeric_field,
  ].filter((field): field is string => !!field)
}

export async function fallbackNotes(
  notes: Note[],
  q: QueryArgs,
  tasks: boolean,
  over: (notes: Note[]) => boolean,
  abort: () => void,
) {
  const enabled = !tasks && queryFields(q).some(frontmatter)
  const pending = notes.filter((n) => n.indexed === false)
  if (enabled) {
    for (const note of pending) note.frontmatterKnown = false
    if (!over(pending))
      for (const note of pending) {
        abort()
        let content: string
        try {
          content = await note.read()
        } catch {
          abort()
          note.read = async () => ''
          continue
        }
        abort()
        Object.assign(note, parseFallback(content), {
          read: async () => content,
        })
      }
  }
  const recovered = enabled
    ? pending.filter((n) => n.frontmatterKnown).length
    : 0
  const remaining = pending.length - recovered
  const header =
    (recovered ? text.recovered(recovered) : '') +
    (remaining
      ? modelText.unindexed(remaining) +
        (enabled && q.where.some((c) => frontmatter(c.field))
          ? text.unchecked()
          : '')
      : '')
  const incomplete =
    remaining > 0 ||
    (recovered > 0 &&
      queryFields(q).some((f) => /^(tag|tasks\.(open|done))$/i.test(f)))
  return { header, incomplete }
}
