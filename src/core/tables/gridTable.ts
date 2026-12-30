import { numberCell } from '../script/tables'

/** A merged area, in indices of the grid. */
export type GridMerge = {
  row: number
  col: number
  rows: number
  cols: number
}

export type GridTable = {
  csv: string
  /** Number of the header row where the grid was taken from. */
  headerRow: number
  /** The header takes two rows. */
  twoLines: boolean
  /** Whether rows above the header were left out of the table. */
  headerMoved: boolean
  /** Text of the rows above the header: a title, a unit line. */
  above: string[]
  /** Columns whose name was joined from two header rows. */
  joined: number
  /** Cells that got the text of a vertical merge. */
  filled: number
  mergesUnknown: boolean
}

/** How many rows are looked at for the header. */
export const HEADER_ROWS = 11

const isNumber = (text: string) =>
  numberCell(text.trim().replace(/%$/, '')) !== null

function csvField(text: string): string {
  return /[",;\t\r\n]|^\s|\s$/.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text
}

/**
 * Makes one CSV table of a grid of cells: finds the header, joins a two-line
 * header and repeats the text of vertical merges. `firstRow` is the number of
 * the grid's first row where it came from, and `headerRows` how many rows at
 * the top may hold the header. Undefined when no cell has a value.
 */
export function gridTable(
  cells: readonly (readonly string[])[],
  merges: readonly GridMerge[] | 'unknown',
  firstRow = 1,
  headerRows?: number,
): GridTable | undefined {
  const width = cells.reduce((max, row) => Math.max(max, row.length), 0)
  const grid = cells.map((row) =>
    Array.from({ length: width }, (_, col) => row[col] ?? ''),
  )
  const has = (row: number, col: number) => !!grid[row]?.[col]?.trim()
  const filledRows = grid.flatMap((row, index) =>
    row.some((cell) => cell.trim()) ? [index] : [],
  )
  if (!filledRows.length) return undefined
  const top = filledRows[0]
  const bottom = filledRows[filledRows.length - 1]
  const used = Array.from({ length: width }, (_, col) => col).filter((col) =>
    filledRows.some((row) => has(row, col)),
  )
  const left = used[0]
  const right = used[used.length - 1]
  const columns = Array.from({ length: right - left + 1 }, (_, i) => left + i)
  const known = merges === 'unknown' ? [] : merges
  const covered = new Set<string>()
  // A merge can reach far beyond the cells that were read.
  for (const merge of known)
    for (
      let row = Math.max(0, merge.row);
      row < Math.min(grid.length, merge.row + merge.rows);
      row++
    )
      for (
        let col = Math.max(0, merge.col);
        col < Math.min(width, merge.col + merge.cols);
        col++
      )
        if (row !== merge.row || col !== merge.col) covered.add(`${row},${col}`)
  const own = (row: number, col: number) =>
    covered.has(`${row},${col}`) ? '' : (grid[row]?.[col] ?? '')

  const counts = grid.map(
    (_, row) => columns.filter((col) => own(row, col).trim()).length,
  )
  const headEnd = Math.min(bottom, (headerRows ?? grid.length) - 1)
  const widest = counts
    .slice(0, headEnd + 1)
    .reduce((max, count) => Math.max(max, count), 0)
  const under = (merge: GridMerge, col: number) =>
    col >= merge.col && col < merge.col + merge.cols
  const acrossAt = (row: number) =>
    known.filter((merge) => merge.row === row && merge.cols > 1)
  /** Whether a row and the one below it are the two lines of one header. */
  const twoLines = (row: number): boolean => {
    const below = row + 1
    const across = acrossAt(row)
    const beside = columns.filter((col) => !across.some((m) => under(m, col)))
    if (below > headEnd) return false
    // Nothing but merged names: the same names stand under each of them.
    if (!beside.length) {
      const groups = across.map((merge) =>
        columns
          .filter((col) => under(merge, col))
          .map((col) => own(below, col).trim()),
      )
      const names = groups.flat().filter(Boolean)
      // Numbers are names, such as years, only if all groups have the same.
      return names.some(isNumber)
        ? groups.length > 1 && new Set(groups.map(String)).size === 1
        : new Set(names).size < names.length
    }
    // A name merged down from this row proves that there are two.
    const spansBoth = (col: number) =>
      known.some((m) => m.row === row && m.rows === 2 && under(m, col))
    if (beside.every(spansBoth) && across.some((m) => m.rows === 1)) return true
    const named = (col: number) =>
      !!own(below, col).trim() && !isNumber(own(below, col))
    // Otherwise names stand under a merged name and nothing under a plain one;
    // a row with both is the first row of the data, or a header below a title.
    return (
      beside.every((col) => !own(row, col).trim() || !has(below, col)) &&
      across.some(
        (merge) =>
          columns.filter((col) => under(merge, col) && named(col)).length >= 2,
      )
    )
  }
  let header = top
  for (let row = top; row <= Math.min(headEnd, top + HEADER_ROWS - 1); row++)
    if (counts[row] >= 2 && (counts[row] * 2 > widest || twoLines(row))) {
      header = row
      break
    }

  const below = header + 1
  const twoRows = twoLines(header)
  let joined = 0
  const names = columns.map((col) => {
    if (!twoRows) return own(header, col)
    const merge = acrossAt(header).find((m) => under(m, col))
    const upper = (merge ? grid[header][merge.col] : own(header, col)).trim()
    const lower = own(below, col).trim()
    if (upper && lower) joined++
    return [upper, lower].filter(Boolean).join(' ')
  })
  const bodyStart = twoRows ? header + 2 : header + 1

  let filled = 0
  for (const merge of known) {
    if (merge.rows < 2 || merge.row < bodyStart) continue
    const text = grid[merge.row]?.[merge.col] ?? ''
    // A repeated number would be added twice.
    if (!text.trim() || isNumber(text)) continue
    const end = Math.min(bottom, merge.row + merge.rows - 1)
    for (let row = merge.row + 1; row <= end; row++) {
      if (has(row, merge.col)) continue
      grid[row][merge.col] = text
      filled++
    }
  }

  const lines = [names]
  for (let row = bodyStart; row <= bottom; row++)
    lines.push(columns.map((col) => grid[row][col]))
  const above: string[] = []
  for (let row = top; row < header; row++) {
    const text = columns
      .map((col) => own(row, col).trim())
      .filter(Boolean)
      .join(' ')
    if (text) above.push(text)
  }
  return {
    // A lone empty cell is written as "": an empty line is not a row.
    csv: lines.map((line) => line.map(csvField).join(',') || '""').join('\n'),
    headerRow: firstRow + header,
    twoLines: twoRows,
    headerMoved: header !== top,
    above,
    joined,
    filled,
    mergesUnknown: merges === 'unknown',
  }
}
