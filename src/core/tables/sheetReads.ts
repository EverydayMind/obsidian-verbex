import type { UnreadRows } from './comparisonText'

/** The end of a `read_range` result of Excel Hands. */
type RangeEnd = {
  sheet?: unknown
  range?: unknown
  sessionId?: unknown
  revision?: unknown
  valueMode?: unknown
  dataExtent?: { outside?: { above?: unknown; below?: UnreadRows } }
  columns?: unknown
  rows?: unknown
}

/** Rows of a sheet from the first row of its data, read in one range or in several. */
export type SheetRead = {
  path: string
  /** Another state means that the workbook changed. */
  state: string
  /** Ranges with the same place hold the same columns of a sheet. */
  place: string
  first: number
  /** The letters above the rows when no row was taken for the names of the columns. */
  letters?: unknown[]
  /** Empty when the rows above them were not read. */
  lines: unknown[][]
  unread?: UnreadRows
}

const letterOf = (column: number): string =>
  column > 0
    ? letterOf(Math.floor((column - 1) / 26)) +
      String.fromCharCode(65 + ((column - 1) % 26))
    : ''
const numberOf = (letters: string): number =>
  [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

const isLines = (lines: unknown[]): lines is unknown[][] =>
  lines.every((line) => Array.isArray(line))

const endOf = ({ first, lines }: SheetRead): number => first + lines.length

/** The rows of `read` that come after those of `start`. */
function rest(start: SheetRead, read: SheetRead, column: number) {
  const known = endOf(start) - read.first
  if (known || read.letters) return read.lines.slice(known)
  // The first line came back as text: a blank cell as the letter of its column, and TRUE as "true".
  const [top, ...lines] = read.lines
  const others = [...start.lines.slice(1), ...lines]
  const blank = top.map((cell, i) => cell === letterOf(column + i))
  // In a column of grades the letter can be the value itself.
  const codes = (i: number) =>
    others.some((row) => /^[A-Z]{1,3}$/.test(String(row[i])))
  if (blank.some((is, i) => is && codes(i))) return undefined
  const value = (cell: unknown, i: number) =>
    (cell === 'true' || cell === 'false') &&
    others.some((row) => typeof row[i] === 'boolean')
      ? cell === 'true'
      : cell
  return [top.map((cell, i) => (blank[i] ? null : value(cell, i))), ...lines]
}

/**
 * Takes a range that starts at the top of the data, and a range below one that was read before: a reader that left out
 * the last rows reads only those, and the rows of both ranges are the table.
 */
export function addSheetRead(
  reads: SheetRead[],
  path: string,
  end: RangeEnd,
): SheetRead | undefined {
  const outside = end.dataExtent?.outside
  const rows: unknown[] = Array.isArray(end.rows) ? end.rows : []
  const lines = [end.columns, ...rows]
  if (!isLines(lines)) return undefined
  const [, from, first, to, last] =
    /^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/.exec(String(end.range)) ?? []
  const height = Number(last) - Number(first) + 1
  const column = from ? numberOf(from) : 0
  // Without the place of its rows a range stands for itself only.
  const placed =
    column > 0 &&
    lines[0].length === numberOf(to) - column + 1 &&
    (rows.length === height || rows.length + 1 === height)
  const letters = placed && rows.length === height ? lines[0] : undefined
  const read: SheetRead = {
    path,
    state: JSON.stringify([end.sessionId, end.revision]),
    place: placed ? JSON.stringify([end.sheet, from, to, end.valueMode]) : '',
    first: Number(first),
    ...(letters && { letters }),
    lines: letters ? lines.slice(1) : lines,
    unread: outside?.below,
  }
  const at = reads.findIndex(
    (earlier) =>
      placed &&
      earlier.path === path &&
      earlier.state === read.state &&
      earlier.place === read.place,
  )
  const earlier = reads[at]
  const start =
    earlier && earlier.first <= read.first && read.first <= endOf(earlier)
      ? earlier
      : undefined
  // The same range can be read again with another choice of the header.
  const again =
    start && endOf(read) === endOf(start) && !read.letters === !start.letters
  if (start && (again || endOf(read) < endOf(start))) return start
  let joined = read
  if (outside?.above) {
    const added = start && rest(start, read, column)
    if (!added) return { ...read, lines: [] }
    joined = {
      ...start,
      lines: [...start.lines, ...added],
      unread: read.unread,
    }
  }
  if (earlier) reads.splice(at, 1)
  if (joined.unread && placed) reads.push(joined)
  if (reads.length > 10) reads.shift()
  return joined
}
