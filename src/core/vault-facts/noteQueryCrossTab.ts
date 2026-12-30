import type { QueryArgs } from './noteQueryArgs'
import * as text from './noteQueryFieldSummaryText'
import {
  type FieldValueCounts,
  VALUE_COUNT_MIN_NOTES,
  fieldValueCounts,
  isCountableField,
} from './noteQueryValueCounts'
import type { Note } from './noteQueryValues'

const MAX_TABLE_CHARS = 1500

const escapeCell = (value: string) => value.replace(/\|/g, '\\|')

function uniqueFields(fields: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const field of fields) {
    const key = field.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(field)
  }
  return result
}

function splitCallJson(q: QueryArgs, rowField: string, colField: string) {
  const callArgs: Record<string, unknown> = {}
  if (q.folder) callArgs.folder = q.folder
  if (q.path) callArgs.path = q.path
  if (q.where.length) callArgs.where = q.where
  if (q.text) callArgs.text = q.text
  callArgs.group_by = rowField
  callArgs.split_by = colField
  return JSON.stringify(callArgs)
}

/** Auto Markdown cross-tab for the first two caller-listed countable fields. */
export function autoCrossTab(notes: Note[], q: QueryArgs): string {
  if (q.group_by || q.offset !== 0 || notes.length < VALUE_COUNT_MIN_NOTES)
    return ''
  const picked: { field: string; data: FieldValueCounts }[] = []
  for (const field of uniqueFields(q.fields)) {
    if (!isCountableField(field)) continue
    const data = fieldValueCounts(notes, field)
    if (!data) continue
    picked.push({ field, data })
    if (picked.length === 2) break
  }
  if (picked.length < 2) return ''
  const [first, second] = picked
  const block = crossTab(notes, first, second)
  return block.length > MAX_TABLE_CHARS
    ? text.crossTabOmitted(
        first.field,
        second.field,
        splitCallJson(q, first.field, second.field),
      )
    : block
}

export function crossTab(
  notes: Note[],
  first: { field: string; data: FieldValueCounts },
  second: { field: string; data: FieldValueCounts },
): string {
  const rowKeys = first.data.counts.map(([v]) => v)
  const colKeys = second.data.counts.map(([v]) => v)
  const rowIdx = new Map(rowKeys.map((v, i) => [v, i]))
  const colIdx = new Map(colKeys.map((v, i) => [v, i]))
  const grid = Array.from({ length: rowKeys.length }, () =>
    Array<number>(colKeys.length).fill(0),
  )
  for (let i = 0; i < notes.length; i++) {
    const r = rowIdx.get(first.data.noteValues[i])
    const c = colIdx.get(second.data.noteValues[i])
    if (r !== undefined && c !== undefined) grid[r][c]++
  }
  const totalLabel = text.crossTabTotalLabel()
  const headerRow = `| ${escapeCell(first.field)} × ${escapeCell(second.field)} | ${colKeys.map(escapeCell).join(' | ')} | ${totalLabel} |`
  const sepRow = `| ${['---', ...colKeys.map(() => '---'), '---'].join(' | ')} |`
  const dataRows = rowKeys.map((rowKey, r) => {
    const rowSum = first.data.counts[r][1]
    return `| ${escapeCell(rowKey)} | ${grid[r].join(' | ')} | ${rowSum} |`
  })
  const colSums = second.data.counts.map(([, count]) => count)
  const totalRow = `| ${totalLabel} | ${colSums.join(' | ')} | ${notes.length} |`
  const block = `${text.crossTabHeader(first.field, second.field, notes.length)}\n${[headerRow, sepRow, ...dataRows, totalRow].join('\n')}`
  return block
}

export function boundedCrossTab(
  notes: Note[],
  first: { field: string; data: FieldValueCounts },
  second: { field: string; data: FieldValueCounts },
): string {
  const block = crossTab(notes, first, second)
  return block.length > MAX_TABLE_CHARS ? '' : block
}
