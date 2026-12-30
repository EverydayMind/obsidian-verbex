import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import { estimateTokens } from '../../utils/llm/estimateTokens'
import { noteProperty } from '../vault-facts/noteProperty'
import { boundedCrossTab } from '../vault-facts/noteQueryCrossTab'
import { frontmatter } from '../vault-facts/noteQueryFacts'
import {
  fieldValueFacts,
  isRealIsoDate,
} from '../vault-facts/noteQueryFieldCheck'
import { rowValue } from '../vault-facts/noteQueryRowValue'
import { noteFromFile } from '../vault-facts/noteQueryScope'
import {
  fieldValueCounts,
  valueCounts,
} from '../vault-facts/noteQueryValueCounts'
import { type Note, values } from '../vault-facts/noteQueryValues'

import { type ToolExecutionContext, resolveFile } from './localToolCommon'
import * as text from './readFilesFactsText'
import { type ReadEntry, packReadFiles } from './readFilesPacking'

const MANY_NOTES = 8
const SOME_NOTES = 4
const MAX_ROWS = 40
const CLOCK_TIME = /^([01]?\d|2[0-4]):[0-5]\d(?!\d)/

/**
 * The notes among the requested paths, also those beyond the path limit, or
 * null when one is not indexed yet: a count that misses a note is worse than
 * none.
 */
export function requestedNotes(
  paths: string[],
  ctx: ToolExecutionContext,
): Note[] | null {
  const notes: Note[] = []
  const seen = new Set<string>()
  for (const path of paths) {
    const file = resolveFile(path, ctx, ['md'])
    if (!file || seen.has(file.path)) continue
    if (isAiPrivatePath(file.path) || /^\.verbex\//i.test(file.path)) continue
    seen.add(file.path)
    const note = noteFromFile(file, ctx)
    if (!note.indexed) return null
    notes.push(note)
  }
  return notes
}

function propertyNames(notes: Note[]): string[] {
  const names = new Map<string, string>()
  for (const note of notes)
    for (const name of Object.keys(note.frontmatter)) {
      const key = name.toLowerCase()
      if (key !== 'position' && frontmatter(name) && !names.has(key))
        names.set(key, name)
    }
  return [...names.values()]
}

const mostly = (notes: Note[], test: (note: Note) => boolean) =>
  notes.length > 0 && notes.filter(test).length * 2 >= notes.length

const isClockTime = (notes: Note[], field: string) =>
  mostly(
    notes.filter((n) => values(n, field)[0]?.text),
    (n) => CLOCK_TIME.test(values(n, field)[0].text),
  )

/**
 * Properties of every requested note, with the counts and the values of the
 * notes whose body did not fit. A model that asked for 29 notes got 25, made up
 * the owner and state of the other four and counted them in its table.
 */
export function readFilesFacts(
  notes: Note[] | null,
  bodyPaths: ReadonlySet<string | undefined>,
  cap: number,
): string {
  if (!notes) return ''
  const missing = notes.filter((n) => !bodyPaths.has(n.path))
  if (
    notes.length < MANY_NOTES &&
    (notes.length < SOME_NOTES || !missing.length)
  )
    return ''
  const fields = propertyNames(notes)
  const counted = fields
    .flatMap((field) => {
      const data = isClockTime(notes, field)
        ? undefined
        : fieldValueCounts(notes, field)
      return data ? [{ field, data }] : []
    })
    .slice(0, 3)
  const dates = fields
    .filter((field) =>
      mostly(notes, (n) => isRealIsoDate(noteProperty(n, field))),
    )
    .slice(0, 2)
  if (!counted.length && !dates.length) return ''
  const selected = [...new Set([...counted.map((x) => x.field), ...dates])]
  const base =
    [
      text.READ_FILES_FACTS_MARKER,
      text.heading(notes.length),
      ...(missing.length ? [text.missing(missing.length)] : []),
    ].join('\n') +
    valueCounts(
      notes,
      counted.map((x) => x.field),
      {},
    ) +
    fieldValueFacts(notes, { fields: selected, offset: 0 })
  const fits = (s: string) => estimateTokens(`\n\n${s}`) <= cap
  if (!fits(base)) return ''
  let result = base
  for (let i = 0; i < counted.length; i++)
    for (let j = i + 1; j < counted.length; j++) {
      const table = boundedCrossTab(notes, counted[i], counted[j])
      if (table && fits(result + table)) result += table
    }
  const lines = missing
    .slice(0, MAX_ROWS)
    .map(
      (note) =>
        `- ${note.path}\t${selected.map((field) => `${field}=${rowValue(note, field).replace(/\s+/g, ' ')}`).join('\t')}`,
    )
  for (let shown = lines.length; shown > 0; shown--) {
    const rows = [
      '',
      '',
      text.rows(missing.length),
      ...lines.slice(0, shown),
      ...(shown < missing.length ? [text.more(missing.length - shown)] : []),
    ].join('\n')
    if (fits(result + rows)) return result + rows
  }
  return result
}

/**
 * Fits the bodies and the facts into one budget. Bodies are cut to make room
 * for the facts only when some were left out anyway.
 */
export function packWithFacts(
  entries: ReadEntry[],
  notes: Note[] | null,
  options: {
    bodyBudget: number
    factsCap: number
    pathsCut: boolean
    notePath: (path: string) => string | undefined
  },
) {
  const { bodyBudget, factsCap, pathsCut, notePath } = options
  const withFacts = (packed: ReturnType<typeof packReadFiles>) => ({
    packed,
    facts: readFilesFacts(
      notes,
      new Set(packed.included.map(notePath)),
      Math.min(factsCap, bodyBudget - packed.usedTokens),
    ),
  })
  const packed = packReadFiles(entries, bodyBudget)
  const cut =
    pathsCut ||
    packed.omitted.length > 0 ||
    ((notes?.length ?? 0) >= MANY_NOTES && packed.truncated.length > 0)
  if (!cut) return withFacts(packed)
  const largest = readFilesFacts(notes, new Set(), factsCap)
  return withFacts(
    largest
      ? packReadFiles(
          entries,
          Math.max(0, bodyBudget - estimateTokens(`\n\n${largest}`)),
        )
      : packed,
  )
}
