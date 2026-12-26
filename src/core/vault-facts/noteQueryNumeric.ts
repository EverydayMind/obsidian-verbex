import { fmValue } from '../tools/propertyMatch'

import { Decimal, inRange } from './decimal'
import { median } from './noteQueryMedian'
import { rowValue } from './noteQueryRowValue'
import { type Note, isBlankValue } from './noteQueryValues'

export type NumericResult = {
  count: number
  sum: Decimal
  overflow: boolean
  missing: number
  lists: number
  invalid: number
  unindexed: number
  commas: number
  examples: string[]
  listExamples: string[]
  commaExamples: string[]
  unindexedExamples: string[]
  /** Numbers too long for the metadata cache: it may have changed their last digits. */
  long: number
  longExamples: string[]
  min?: { value: Decimal; path: string; ties: number }
  max?: { value: Decimal; path: string; ties: number }
  median?: ReturnType<typeof median>
}
const cut = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s
/** A property without quotes is read as a binary number: seventeen digits, or a whole number over 2^53, are not all its own. */
const isLong = (value: number): boolean =>
  Number.isInteger(value)
    ? !Number.isSafeInteger(value)
    : new Decimal(value).precision() > 16
function rawValue(note: Note, field: string): unknown {
  switch (field.toLowerCase()) {
    case 'file.size':
      return note.stat.size
    case 'tasks.open':
      return note.listItems.filter((i) => i.task === ' ').length
    case 'tasks.done':
      return note.listItems.filter(
        (i) => i.task !== undefined && i.task !== ' ',
      ).length
    case 'text_count':
      return note.textCount
    default:
      return fmValue(note.frontmatter, field)
  }
}
export function aggregateNumeric(
  notes: Note[],
  field: string,
  options?: { median?: boolean },
): NumericResult {
  const numbers: Decimal[] | undefined = options?.median ? [] : undefined
  const result: NumericResult = {
    count: 0,
    sum: new Decimal(0),
    overflow: false,
    missing: 0,
    lists: 0,
    invalid: 0,
    unindexed: 0,
    commas: 0,
    examples: [],
    listExamples: [],
    commaExamples: [],
    unindexedExamples: [],
    long: 0,
    longExamples: [],
  }
  for (const note of [...notes].sort((a, b) =>
    a.path.localeCompare(b.path, 'ko'),
  )) {
    const lower = field.toLowerCase()
    if (
      (lower.startsWith('tasks.')
        ? note.indexed === false
        : (note.frontmatterKnown ?? note.indexed) === false) &&
      lower !== 'file.size' &&
      lower !== 'text_count'
    ) {
      result.unindexed++
      if (result.unindexedExamples.length < 2)
        result.unindexedExamples.push(cut(note.path, 120))
      continue
    }
    let raw = rawValue(note, field)
    if ((Array.isArray(raw) ? raw : [raw]).every(isBlankValue)) {
      result.missing++
      continue
    }
    if (Array.isArray(raw)) {
      if (raw.length > 1) {
        result.lists++
        if (result.listExamples.length < 2)
          result.listExamples.push(
            `${cut(note.path, 120)}=${rowValue(note, field, 40)}`,
          )
        continue
      }
      raw = raw[0]
    }
    const s = typeof raw === 'string' ? raw.trim() : ''
    const comma = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)
    const number = new Decimal(
      typeof raw === 'number'
        ? raw
        : comma || /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)
          ? s.replaceAll(',', '')
          : NaN,
    )
    if (!inRange(number)) {
      result.invalid++
      if (result.examples.length < 3) {
        let value: string = typeof raw
        try {
          value = typeof raw === 'string' ? raw : (JSON.stringify(raw) ?? value)
        } catch {
          // Values JSON cannot write (cycles, BigInt) show their type name.
        }
        result.examples.push(`${cut(note.path, 120)}=${cut(value, 40)}`)
      }
      continue
    }
    if (comma) {
      result.commas++
      if (result.commaExamples.length < 2)
        result.commaExamples.push(`${cut(note.path, 120)}=${cut(s, 40)}`)
    }
    if (typeof raw === 'number' && isLong(raw)) {
      result.long++
      if (result.longExamples.length < 2)
        result.longExamples.push(`${cut(note.path, 120)}=${raw}`)
    }
    result.count++
    numbers?.push(number)
    if (!result.overflow) {
      result.sum = result.sum.plus(number)
      if (!inRange(result.sum)) result.overflow = true
    }
    for (const key of ['min', 'max'] as const) {
      const previous = result[key]
      if (
        !previous ||
        (key === 'min' ? number.lt(previous.value) : number.gt(previous.value))
      )
        result[key] = { value: number, path: cut(note.path, 120), ties: 1 }
      else if (number.eq(previous.value)) previous.ties++
    }
  }
  if (numbers) result.median = median(numbers)
  return result
}
