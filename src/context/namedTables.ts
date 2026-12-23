import { stripKoreanParticle } from '../core/rag/bm25'
import {
  rangeText,
  tableLayout,
} from '../core/rag/documentSources/textFileParts'
import { L } from '../i18n/modelText'

import type { IndexedTables } from './indexedTables'
import { datePatterns } from './questionPeriods'

const MAX_TABLES = 2
/** Words of the request a table must hold; a date in it counts as one. */
const MIN_SHARED = 3

/** For a table that no note names, its name and columns must fit as well. */
const MIN_SHARED_UNNAMED = 4
const MIN_NAMES_UNNAMED = 2
/** A note can list hundreds of files; only the best named ones are read. */
const MAX_NAMED_READ = 8

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

/** Tables whose file name the note gives, in a link or in plain text. */
export function tablesNamedIn(
  text: string,
  notePath: string,
  tables: readonly string[],
): string[] {
  if (!/\.(csv|tsv)/i.test(text)) return []
  const found = new Map<string, string[]>()
  for (const path of tables) {
    const name = nameOf(path)
    const at = text.indexOf(name)
    // "data.csv" is not named by a note that says "old-data.csv".
    if (at < 0 || /[\p{L}\p{N}_-]/u.test(text[at - 1] ?? '')) continue
    found.set(name, [...(found.get(name) ?? []), path])
  }
  return [...found.values()].flatMap((paths) => {
    if (paths.length === 1) return paths
    const near = paths.filter((path) => folderOf(path) === folderOf(notePath))
    const written = paths.filter((path) => text.includes(path))
    return written.length === 1 ? written : near
  })
}

/** A Korean verb keeps its first two letters: "확보되는" is in "확보전력". */
function requestWords(query: string): string[][] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words)].flatMap((word) => {
    if (/\d/.test(word)) return []
    if (!/[가-힣]/.test(word)) return word.length < 4 ? [] : [[word]]
    const stem = stripKoreanParticle(word)
    return stem.length < 2 ? [] : [[stem, stem.slice(0, 2)]]
  })
}

/** How much of the request a table holds; 0 when it has too little of it. */
export function tableCloseness(
  text: string,
  path: string,
  query: string,
  named = true,
  now = new Date(),
): number {
  const lines = text.replace(/\r/g, '').split('\n')
  const head = tableLayout(lines, path).head.map((at) => rangeText(lines, at))
  const names = [nameOf(path), ...head].join('\n').toLowerCase()
  const body = text.toLowerCase()
  const words = requestWords(query)
  const count = (where: string) =>
    words.filter((forms) => forms.some((form) => where.includes(form))).length
  const shared = count(`${names}\n${body}`)
  const inNames = count(names)
  const dated = datePatterns(query, now).some((date) => date.test(body)) ? 1 : 0
  if (shared + dated < (named ? MIN_SHARED : MIN_SHARED_UNNAMED)) return 0
  if (!named && inNames < MIN_NAMES_UNNAMED) return 0
  // Column names tell more about a table than words somewhere in its rows.
  return shared + 2 * dated + inNames / 2
}

export type FoundTable = { path: string; note?: string; text: string }

/**
 * A note about a data set ranks high for a question about it, but the values
 * are in the file the note names, and a table of numbers alone ranks low.
 * Returns the closest tables that are not in the search result themselves.
 */
export async function relatedTables(
  notes: readonly string[],
  tables: IndexedTables,
  query: string,
  read: (path: string) => Promise<{ text: string } | null | undefined>,
  now = new Date(),
): Promise<FoundTable[]> {
  if (!tables.all.length) return []
  const named = new Map<string, string>()
  for (const note of new Set(notes)) {
    const source = await read(note)
    if (!source) continue
    for (const path of tablesNamedIn(source.text, note, tables.all))
      if (!named.has(path)) named.set(path, note)
  }
  const words = requestWords(query).flat()
  const inName = (path: string) =>
    words.filter((word) => nameOf(path).toLowerCase().includes(word)).length
  const best = [...named.keys()]
    .sort((a, b) => inName(b) - inName(a))
    .slice(0, MAX_NAMED_READ)
  const found: (FoundTable & { score: number })[] = []
  for (const path of new Set([...best, ...tables.ranked])) {
    const table = await read(path)
    if (!table) continue
    const note = named.get(path)
    const score = tableCloseness(table.text, path, query, !!note, now)
    found.push({ path, note, text: table.text, score })
  }
  return found
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_TABLES)
}

export function namedTableNotice(note: string): string {
  const name = nameOf(note).replace(/\.md$/i, '')
  return L({
    ko: `('${name}' 노트가 가리키는 자료 파일)`,
    en: `(Data file named by the note '${name}')`,
  })
}
