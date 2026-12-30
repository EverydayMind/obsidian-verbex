import { type SourceTable, namedCellTable } from './readTables'

type Filter = { column: string; op: string; value: string }
export type ChartRowScope = { filter: Filter[]; tableNumber?: number }

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const label = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && !/[\r\n]/.test(value)
const filterOps = new Set([
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'prefix',
  'contains',
])

function filters(value: unknown): value is Filter[] {
  return (
    Array.isArray(value) &&
    value.every(
      (part: unknown) =>
        record(part) &&
        label(part.column) &&
        typeof part.op === 'string' &&
        filterOps.has(part.op) &&
        typeof part.value === 'string' &&
        !/[\r\n]/.test(part.value),
    )
  )
}

/**
 * The rows of an analysis when all rows it selected are in the result. A limit or
 * an order in the call changes nothing: matchedRows counts all selected rows.
 */
export function chartRows(
  args: unknown,
  structured: string | undefined,
  text: string,
): { table: SourceTable; scope: ChartRowScope } | undefined {
  if (!record(args) || !record(args.analysis)) return
  const { analysis } = args
  if (
    Object.hasOwn(args, 'join') ||
    (analysis.offset !== undefined && analysis.offset !== 0) ||
    (analysis.type !== undefined && analysis.type !== 'rows') ||
    (analysis.type_ !== undefined && analysis.type_ !== 'rows')
  )
    return
  const lines = structured
    ? [structured]
    : text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith('{'))
  if (lines.length !== 1) return
  const result: unknown = JSON.parse(lines[0])
  if (
    !record(result) ||
    result.type !== 'rows' ||
    result.truncated !== false ||
    result.nextOffset !== null ||
    Object.hasOwn(result, 'join') ||
    !Array.isArray(result.columns) ||
    !result.columns.length ||
    !result.columns.every(label) ||
    new Set(result.columns).size !== result.columns.length ||
    !Array.isArray(result.rows) ||
    !positiveInteger(result.matchedRows) ||
    result.rows.length !== result.matchedRows ||
    !positiveInteger(result.totalRows) ||
    result.matchedRows > result.totalRows
  )
    return

  const filter = result.filter ?? []
  if (!filters(filter)) return
  if (
    filter.length
      ? result.filteredRows !== result.matchedRows
      : result.matchedRows !== result.totalRows ||
        (result.filteredRows !== undefined &&
          result.filteredRows !== result.totalRows) ||
        (analysis.filter !== undefined &&
          (!Array.isArray(analysis.filter) || analysis.filter.length !== 0))
  )
    return
  const tableNumber = record(result.table) ? result.table.index : undefined
  if (
    (result.table !== undefined && !positiveInteger(tableNumber)) ||
    (args.table !== undefined && args.table !== tableNumber)
  )
    return

  const rowNumbers = new Set<number>()
  const rows: string[][] = []
  for (const row of result.rows as unknown[]) {
    if (
      !record(row) ||
      !positiveInteger(row.rowNumber) ||
      row.rowNumber > result.totalRows ||
      rowNumbers.has(row.rowNumber) ||
      Object.hasOwn(row, 'truncatedColumns') ||
      !Array.isArray(row.values) ||
      row.values.length !== result.columns.length ||
      !row.values.every((value: unknown) => typeof value === 'string')
    )
      return
    rowNumbers.add(row.rowNumber)
    rows.push(row.values)
  }
  const table = namedCellTable(result.columns, rows)
  return table?.rows.length === rows.length
    ? {
        table,
        scope: { filter, ...(positiveInteger(tableNumber) && { tableNumber }) },
      }
    : undefined
}
