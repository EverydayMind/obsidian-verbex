import { isTablePath } from '../core/rag/documentSources/textFiles'

import type { ContextItem } from './ContextBuilder'
import type { IndexedTables } from './indexedTables'
import { namedTableNotice, relatedTables, tableCloseness } from './namedTables'
import { tableExcerpt } from './tableExcerpt'

/** A table this short is shown whole; from a longer one only some rows. */
const WHOLE_CHARS = 2_400
const CUT_SIZES = [1_200, 900, 600]
/** Notes at the end of the ranking that may give their room to a table. */
const MAX_MOVED_OUT = 4

/** The longest excerpt of a table that fits, or '' when none does. */
function fittingTableExcerpt(
  text: string,
  path: string,
  query: string,
  fits: (excerpt: string) => boolean,
): string {
  const whole = tableExcerpt(text, path, query, WHOLE_CHARS, undefined, true)
  if (whole && fits(whole)) return whole
  for (const chars of CUT_SIZES) {
    const excerpt = tableExcerpt(text, path, query, chars)
    if (excerpt && fits(excerpt)) return excerpt
  }
  return ''
}

export type ContextRoom = {
  /** Takes the room for a text, or for what it adds to the one it replaces. */
  take: (text: string, replaced?: string) => boolean
  /** Leaves an item in the list by its path only; returns how to undo it. */
  moveOut: (item: ContextItem) => () => void
}

/**
 * Fills in the tables of a search result, before notes use up the room: a few
 * rows without their column names say nothing. A table that holds what the
 * request asks about may take the place of the weakest keyword excerpts.
 * Changes the items in place and returns the tables to add.
 */
export async function expandTables(
  included: readonly ContextItem[],
  candidates: readonly ContextItem[],
  tables: IndexedTables,
  query: string,
  read: (path: string) => Promise<{ text: string } | null | undefined>,
  { take, moveOut }: ContextRoom,
): Promise<ContextItem[]> {
  const spare = included
    .filter((item) => item.source === 'bm25' && !isTablePath(item.path))
    .slice(-MAX_MOVED_OUT)
  const excerptOf = (
    text: string,
    path: string,
    close: boolean,
    fits: (excerpt: string) => boolean,
    keep?: string,
  ) => {
    let excerpt = fittingTableExcerpt(text, path, query, fits)
    if (excerpt || !close) return excerpt
    const before = [...spare]
    const undo: (() => void)[] = []
    while (!excerpt) {
      const at = spare.findLastIndex((item) => item.path !== keep)
      if (at < 0) break
      undo.push(moveOut(spare.splice(at, 1)[0]))
      excerpt = fittingTableExcerpt(text, path, query, fits)
    }
    if (excerpt) return excerpt
    for (const putBack of undo) putBack()
    spare.splice(0, spare.length, ...before)
    return ''
  }
  for (const item of candidates.filter(({ path }) => isTablePath(path))) {
    try {
      const source = await read(item.path)
      if (!source) continue
      const close = tableCloseness(source.text, item.path, query) > 0
      const expanded = excerptOf(source.text, item.path, close, (excerpt) =>
        take(excerpt, item.snippet),
      )
      if (expanded) item.expandedSnippet = expanded
    } catch {
      /* Optional enhancement must not disrupt retrieval. */
    }
  }
  try {
    const present = new Set(included.map((item) => item.path))
    const absent = (paths: string[]) => paths.filter((p) => !present.has(p))
    const notes = included.filter(
      (item) => !item.formatSource && /\.md$/i.test(item.path),
    )
    const related = await relatedTables(
      notes.map((item) => item.path),
      { all: absent(tables.all), ranked: absent(tables.ranked) },
      query,
      read,
    )
    return related.flatMap(({ path, note, text }, index): ContextItem[] => {
      const notice = note ? `${namedTableNotice(note)}\n` : ''
      const excerpt = excerptOf(
        text,
        path,
        index === 0,
        (value) => take(notice + value),
        note,
      )
      if (!excerpt) return []
      return [
        {
          source: note ? 'wikilink' : 'bm25',
          path,
          score: null,
          heading: null,
          snippet: notice + excerpt,
          included_in_context: true,
        },
      ]
    })
  } catch {
    return []
  }
}
