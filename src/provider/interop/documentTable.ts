import { gridNotes } from '../../core/tables/gridNotes'
import { type GridMerge, gridTable } from '../../core/tables/gridTable'
import { markdownRow, visibleText } from '../../core/tables/readTables'
import { L } from '../../i18n/modelText'

import { type PluginCall, type TableAnswer, problem } from './pluginTableCall'

type Grid = { cells: string[][]; merges: GridMerge[] }

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The text of a cell, a nested table included. */
function cellText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? ''
  const name = node.nodeName.toLowerCase()
  if (name === 'br') return ' '
  const text = Array.from(node.childNodes, cellText).join('')
  return name === 'td' || name === 'th' || name === 'tr' ? `${text} ` : text
}

function htmlGrid(html: string): Grid | undefined {
  const table = new DOMParser()
    .parseFromString(html, 'text/html')
    .querySelector('table')
  if (!table) return undefined
  const cells: string[][] = []
  const merges: GridMerge[] = []
  const taken = new Set<string>()
  let width = 0
  // Only this table's own rows: a nested table is the text of its cell.
  Array.from(table.rows).forEach((line, row) => {
    cells[row] = []
    let col = 0
    for (const cell of Array.from(line.cells)) {
      while (taken.has(`${row},${col}`)) col++
      const rows = Math.min(cell.rowSpan || 1, table.rows.length - row)
      const cols = cell.colSpan || 1
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) taken.add(`${row + r},${col + c}`)
      if (rows > 1 || cols > 1) merges.push({ row, col, rows, cols })
      cells[row][col] = clean(cellText(cell))
      col += cols
      width = Math.max(width, col)
    }
  })
  return {
    cells: cells.map((line) =>
      Array.from({ length: width }, (_, c) => line[c] ?? ''),
    ),
    merges,
  }
}

function markdownGrid(lines: string[]): Grid {
  const cells = lines
    .filter((_, index) => index !== 1)
    .map((line) =>
      markdownRow(line).map((cell) => clean(visibleText(cell.trim()))),
    )
  // KorDoc writes a table with merged cells as HTML.
  return { cells, merges: [] }
}

/** Splits KorDoc's text of one table into the table and the lines around it. */
function splitTable(content: string) {
  const lines = content.split('\n').slice(1)
  let at = 0
  let title: string | undefined
  while (at < lines.length) {
    const line = lines[at].trim()
    const heading = /^\*\*(.*)\*\*$/.exec(line)?.[1]
    if (line && heading === undefined) break
    title ??= heading && visibleText(heading)
    at++
  }
  let end = at
  let grid: Grid | undefined
  if (lines[at]?.startsWith('<table')) {
    let depth = 0
    do {
      depth += (lines[end].match(/<table\b/g) ?? []).length
      depth -= (lines[end].match(/<\/table>/g) ?? []).length
      end++
    } while (depth > 0 && end < lines.length)
    grid = htmlGrid(lines.slice(at, end).join('\n'))
  } else if (
    lines[at]?.startsWith('|') &&
    /^\|[\s:|-]+\|$/.test(lines[at + 1] ?? '')
  ) {
    while (lines[end]?.startsWith('|')) end++
    grid = markdownGrid(lines.slice(at, end))
  }
  return { grid, title, rest: lines.slice(end).filter((line) => line.trim()) }
}

async function readOne(
  call: PluginCall,
  path: string,
  index: number,
  extra: string[],
): Promise<TableAnswer> {
  const { structured, content } = await call({ path, table: index })
  if (structured.complete !== true) {
    const length = Number(structured.characters) || 0
    return problem(
      L({
        ko: `표 ${index}번은 8,000자에서 잘려 넘기지 않았다(전체 ${length}자). 문서에서 표를 나누거나, 필요한 값을 CSV 파일로 옮겨 읽는다.`,
        en: `Table ${index} is cut at 8,000 characters (${length} in all), so it is not passed. Split the table in the document, or move the values needed into a CSV file.`,
      }),
    )
  }
  const { grid, title, rest } = splitTable(content)
  const table = grid && gridTable(grid.cells, grid.merges)
  if (!table)
    return problem(
      L({
        ko: `${index}번을 표로 읽지 못했다(칸이 하나이거나 열이 하나인 표). read_document로 글을 읽는다.`,
        en: `Table ${index} could not be read as a table (a single cell or a single column). Read its text with read_document.`,
      }),
    )
  return {
    kind: 'table',
    csv: table.csv,
    pick: String(index),
    notes: [
      ...(title
        ? [L({ ko: `표 제목: ${title}`, en: `Table title: ${title}` })]
        : []),
      ...gridNotes(table),
      ...rest,
      ...extra,
    ],
  }
}

/** Reads one table of a document through KorDoc Transform `read_tables`. */
export async function readDocumentTable(
  call: PluginCall,
  path: string,
  pick: string | undefined,
): Promise<TableAnswer> {
  if (pick !== undefined) {
    if (!/^[1-9]\d{0,4}$/.test(pick.trim()))
      return problem(
        L({
          ko: `문서의 표는 번호로 고른다. 예: \`${path}#2\``,
          en: `Choose a table of a document by its number, for example \`${path}#2\``,
        }),
      )
    return readOne(call, path, Number(pick), [])
  }
  const { structured, content } = await call({ path })
  const count = structured.tables
  // Behind the only table's line, KorDoc tells which pages it could not see.
  if (count === 1)
    return readOne(
      call,
      path,
      1,
      content
        .split('\n')
        .slice(2)
        .filter((line) => line.trim()),
    )
  if (typeof count !== 'number' || count < 1)
    return problem(
      L({
        ko: `문서에서 표를 찾지 못했다.\n${content}`,
        en: `No table was found in the document.\n${content}`,
      }),
    )
  return problem(
    L({
      ko: `문서에 표가 ${count}개다. 읽을 표의 번호를 경로 뒤에 #으로 적는다. 예: \`${path}#1\`\n${content}`,
      en: `The document has ${count} tables. Write the number of the table behind the path with #, for example \`${path}#1\`\n${content}`,
    }),
  )
}
