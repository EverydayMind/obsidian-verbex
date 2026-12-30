import { delimitedRows, numberCell } from '../script/tables'
import {
  bare,
  codeBlocks,
  inItem,
  indentOf,
  propertiesEnd,
  tableAt,
} from '../tools/markdownLines'

export type SourceTable = { header: string[]; rows: string[][] }

function columnNumber(text: string): number {
  return /^[A-Z]{1,3}$/.test(text)
    ? [...text].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)
    : 0
}

/** The letter of a sheet column that stands at this place of a table, not a heading like ID. */
export function isColumnLetter(header: string[], index: number): boolean {
  const column = columnNumber(header[index])
  if (!column) return false
  if (column > index && column <= index + 26) return true
  // A range far to the right: the letters go on from one cell to the next.
  return (
    columnNumber(header[index - 1] ?? '') === column - 1 ||
    columnNumber(header[index + 1] ?? '') === column + 1
  )
}

const INLINE_MARK = new RegExp(
  [
    /\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])/,
    /\[\[([^\]]*)\]\]/,
    /\[((?:\\.|[^\]\\])*)\]\((?:\\.|[^()\\]|\([^()]*\))*\)/,
    /==((?:\\.|[^=\\]|=(?!=))*)==/,
    /`([^`]*)`/,
    /<br\s*\/?>|\*\*/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
  'gi',
)

export function visibleText(text: string): string {
  return text.replace(
    INLINE_MARK,
    (
      mark,
      escaped: string | undefined,
      wiki: string | undefined,
      label: string | undefined,
      highlight: string | undefined,
      code: string | undefined,
    ) => {
      if (escaped !== undefined) return escaped
      if (code !== undefined) return code.replace(/\\\|/g, '|')
      if (wiki !== undefined) return visibleText(wiki.replace(/^[^|]*\|/, ''))
      if (label !== undefined) return visibleText(label)
      if (highlight !== undefined) return visibleText(highlight)
      return mark === '**' ? '' : ' '
    },
  )
}

const cleanCell = (text: string): string =>
  text.replace(/\s+/g, ' ').trim().normalize('NFC')

export function markdownRow(line: string): string[] {
  const text = bare(line).trim()
  const cells = ['']
  for (const part of text.match(/\\[^]|[^|\\]+|[^]/g) ?? []) {
    if (part === '|') cells.push('')
    else cells[cells.length - 1] += part
  }
  if (text.startsWith('|')) cells.shift()
  if (cells.at(-1) === '' && text.endsWith('|')) cells.pop()
  return cells
}

const MIN_BODY_ROWS = 5

function sourceTable(
  lines: string[][],
  promoteHeader = true,
): SourceTable | undefined {
  const [first, ...body] = lines
  const width = first?.length ?? 0
  if (width < 2 || body.length < MIN_BODY_ROWS) return undefined
  let header = first.map(cleanCell)
  let rows = body
    .map((row) => row.slice(0, width).map(cleanCell))
    .filter((row) => row.some(Boolean))
  if ((rows.length + 1) * width > 20_000) return undefined
  if (
    promoteHeader &&
    header.filter((cell, i) => !cell || isColumnLetter(header, i)).length * 2 >=
      width
  ) {
    const promoted = rows
      .slice(0, 5)
      .findIndex(
        (row) =>
          row.filter(Boolean).length * 5 >= width * 4 &&
          row.every((cell) => numberCell(cell) === null),
      )
    if (promoted >= 0) {
      header = rows[promoted]
      rows = rows.slice(promoted + 1)
    }
  }
  if (rows.length < MIN_BODY_ROWS) return undefined
  const pad = (row: string[]) =>
    Array.from({ length: width }, (_, i) => row[i] ?? '')
  return { header: pad(header), rows: rows.map(pad) }
}

export function markdownTables(text: string): SourceTable[] {
  // An alias pipe belongs to the cell even when the note leaves it unescaped.
  const lines = text
    .split(/\r?\n/)
    .map((line) =>
      line.replace(/\\.|\[\[[^\]]*\]\]/g, (part) =>
        part.startsWith('[[') ? part.replace(/\\?\|/g, '\\|') : part,
      ),
    )
  const blocks = codeBlocks(lines)
  const tables: SourceTable[] = []
  let block = 0
  for (let i = propertiesEnd(lines) + 1; i < lines.length; i++) {
    if (blocks[block]?.open === i) {
      i = blocks[block++].close
      continue
    }
    if (!/^\s*\|?\s*:?-+:?\s*\|/.test(bare(lines[i + 1]))) continue
    if (indentOf(lines[i]) >= 4 && !inItem(lines, i)) continue
    const range = tableAt(lines, i)
    if (!range || range.open !== i) continue
    const table = sourceTable(
      [lines[i], ...lines.slice(i + 2, range.close + 1)].map((line) =>
        markdownRow(line).map(visibleText),
      ),
    )
    if (table) tables.push(table)
    i = range.close
  }
  return tables
}

export function delimitedTable(
  text: string,
  path: string,
): SourceTable | undefined {
  return sourceTable(delimitedRows(text, path))
}

function cellText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  return typeof value === 'number' ? String(value) : ''
}

/** The values of a sheet, with the names of the columns first. */
export function cellTable(lines: unknown[][]): SourceTable | undefined {
  return sourceTable(lines.map((line) => line.map(cellText)))
}

export function namedCellTable(
  columns: string[],
  rows: string[][],
): SourceTable | undefined {
  return sourceTable([columns, ...rows], false)
}
