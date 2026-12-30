import { gridNotes } from '../../core/tables/gridNotes'
import {
  type GridMerge,
  HEADER_ROWS,
  gridTable,
} from '../../core/tables/gridTable'
import {
  type CellRange,
  type SheetValue,
  parseCellRange,
  rangeText,
  sheetValues,
} from '../../core/tables/sheetValues'
import { L } from '../../i18n/modelText'

import { HostInternalReadError } from './hostReadResult'
import {
  type PluginCall,
  type TableAnswer,
  isObject,
  problem,
} from './pluginTableCall'
import type { JsonObject } from './protocol'
import { chooseSheet, parsePick, rangesText, sheetText } from './sheetPick'

/** Excel Hands limits one read to 5,000 cells and 40,000 characters. */
const CALL_CELLS = 5000
const FIRST_CELLS = 1000
const AIMED_CHARS = 34_000
const TABLE_CELLS = 200_000
/** Excel Hands names at most this many other sheets. */
const NAMED_SHEETS = 10

class SheetChanged extends Error {}

type Probe = {
  sheet: string
  extent?: CellRange
  others: string[]
  sessionId: unknown
  revision: unknown
}

const unexpected = () =>
  problem(
    L({
      ko: 'Excel Hands가 물은 것과 다른 답을 주었다. 플러그인 판을 확인한다.',
      en: 'Excel Hands answered something other than what was asked. Check the plugin version.',
    }),
  )

async function probe(
  call: PluginCall,
  path: string,
  sheet?: string,
): Promise<Probe | undefined> {
  const { structured } = await call({
    path,
    ...(sheet === undefined ? {} : { sheet }),
    // Next to a long text, Excel Hands leaves out the names of other sheets.
    range: 'XFD1048576',
    values: 'raw',
    header: false,
  })
  const data = structured.dataExtent
  if (typeof structured.sheet !== 'string' || !isObject(data)) return undefined
  const others = structured.otherSheets
  return {
    sheet: structured.sheet,
    extent:
      typeof data.range === 'string' ? parseCellRange(data.range) : undefined,
    others: Array.isArray(others) ? others.map(String) : [],
    sessionId: structured.sessionId,
    revision: structured.revision,
  }
}

type Chunk = { rows: SheetValue[][]; structured: JsonObject; chars: number }

/** One read of an exact range; undefined when the answer is not that range. */
async function chunk(
  call: PluginCall,
  args: Record<string, unknown>,
  asked: CellRange,
  values: 'raw' | 'values',
  from: Probe,
): Promise<Chunk | undefined> {
  const { structured, content } = await call({
    ...args,
    range: rangeText(asked),
    values,
    header: false,
  })
  if (
    structured.sessionId !== from.sessionId ||
    structured.revision !== from.revision
  )
    throw new SheetChanged()
  const height = asked.bottom - asked.top + 1
  const width = asked.right - asked.left + 1
  const { rows, range, cells } = structured
  const got = typeof range === 'string' ? parseCellRange(range) : undefined
  if (
    !got ||
    rangeText(got) !== rangeText(asked) ||
    cells !== height * width ||
    !Array.isArray(rows) ||
    rows.length !== height ||
    rows.some((row) => !Array.isArray(row) || row.length !== width)
  )
    return undefined
  return {
    rows: rows as SheetValue[][],
    structured,
    chars: content.length + JSON.stringify(structured).length,
  }
}

type Read = {
  stored: SheetValue[][]
  shown: SheetValue[][]
  merges: Set<string> | 'unknown'
  hidden: number
  noResult: number
  dirty: boolean
}

/** Merged areas and hidden rows of one chunk, as far as the plugin told them. */
function addFacts(read: Read, chunks: Chunk[]) {
  const facts = chunks.flatMap((part): Record<string, unknown>[] => {
    const fact: unknown = part.structured.rangeFacts
    return isObject(fact) ? [fact] : []
  })
  const merges = facts.map((fact) => fact.merges)
  const listed = merges.find(Array.isArray)
  // Facts that do not fit beside a nearly full result are left out silently.
  const dropped = chunks.every(
    ({ chars }) => (chars > 7700 && chars <= 8000) || chars > 39_700,
  )
  if (listed) {
    if (read.merges !== 'unknown')
      for (const merge of listed) read.merges.add(String(merge))
  } else if (merges.some((count) => count !== 0)) read.merges = 'unknown'
  else if (!facts.length && dropped) read.merges = 'unknown'
  const hidden = facts.map((fact) => fact.hiddenRows)
  const rows = hidden.find(Array.isArray)
  read.hidden += rows
    ? rows.length
    : Number(hidden.find((count) => typeof count === 'number') ?? 0)
}

type Part = { area: CellRange; read: Read }

/** Rows and merges of ranges that were read, as one grid. */
function gridOf(parts: Part[]) {
  const numbers: number[] = []
  const merges: GridMerge[] = []
  let unknown = false
  let cut = false
  for (const { area, read } of parts) {
    if (read.merges === 'unknown') unknown = true
    else
      for (const text of read.merges) {
        const merge = parseCellRange(text)
        if (!merge) continue
        const top = Math.max(merge.top, area.top)
        cut ||= merge.top < area.top
        const left = Math.max(merge.left, area.left)
        merges.push({
          row: numbers.length + top - area.top,
          col: left - area.left,
          rows: Math.min(merge.bottom, area.bottom) - top + 1,
          cols: Math.min(merge.right, area.right) - left + 1,
        })
      }
    for (const index of read.stored.keys()) numbers.push(area.top + index)
  }
  const values = sheetValues(
    parts.flatMap(({ read }) => read.stored),
    parts.flatMap(({ read }) => read.shown),
    parts[0].area.left,
  )
  const table = gridTable(
    values.cells,
    unknown ? 'unknown' : merges,
    0,
    // Several ranges: the first one has the header.
    parts.length > 1 ? parts[0].read.stored.length : undefined,
  )
  return {
    // The header can have a row number of any of the ranges.
    table: table && { ...table, headerRow: numbers[table.headerRow] },
    notes: cut
      ? [
          L({
            ko: '범위가 세로로 합친 칸의 중간에서 시작해 그 칸의 글자가 빠졌다. 합친 칸의 첫 행부터 적는다.',
            en: 'A range starts inside vertically merged cells, so their text is missing. Start at the first row of the merge.',
          }),
          ...values.notes,
        ]
      : values.notes,
  }
}

/** The rows of the header in the rows that were read. */
function headerOf(part: Part): CellRange {
  const { table } = gridOf([part])
  const top = table?.headerRow ?? part.area.top
  return { ...part.area, top, bottom: top + (table?.twoLines ? 1 : 0) }
}

/** How to read a table in parts, each with the header of the sheet. */
function tooLong(
  path: string,
  sheet: string,
  area: CellRange,
  header: CellRange,
  fits: number,
): TableAnswer {
  const first = { ...area, bottom: area.top + fits - 1 }
  const next = {
    ...area,
    top: area.top + fits,
    bottom: area.top + 2 * fits - 1,
  }
  const inside = header.top >= first.top && header.top <= first.bottom
  const [one, two] = [inside ? [first] : [header, first], [header, next]].map(
    (ranges) => `\`${path}#${sheetText(sheet)}!${rangesText(ranges)}\``,
  )
  const rows = area.bottom - area.top + 1
  return problem(
    L({
      ko: `표가 커서(${rows}행) 시간 안에 다 읽지 못한다. 범위를 나눠 한 번에 하나씩 실행한다. 둘째 범위부터는 머리글 행을 앞에 함께 적는다. 예: ${one}, 다음은 ${two}`,
      en: `The table is too long (${rows} rows) to read in time. Read it in ranges, one in each run, and from the second on write the header row in front. Example: ${one}, then ${two}`,
    }),
  )
}

async function readCells(
  call: PluginCall,
  path: string,
  from: Probe,
  area: CellRange,
  until: number,
  /** The range before this one, which has the header. */
  first?: Part,
): Promise<Read | TableAnswer> {
  const started = Date.now()
  const width = area.right - area.left + 1
  const read: Read = {
    stored: [],
    shown: [],
    merges: new Set(),
    hidden: 0,
    noResult: 0,
    dirty: false,
  }
  const args = { path, sheet: from.sheet }
  let limit = Math.max(1, Math.floor(CALL_CELLS / width))
  let size = Math.max(1, Math.floor(FIRST_CELLS / width))
  let chunks = 0
  for (let top = area.top; top <= area.bottom; ) {
    const rows = Math.min(size, limit, area.bottom - top + 1)
    const asked = { ...area, top, bottom: top + rows - 1 }
    let stored: Chunk | undefined
    let shown: Chunk | undefined
    try {
      stored = await chunk(call, args, asked, 'raw', from)
      shown = stored && (await chunk(call, args, asked, 'values', from))
    } catch (error) {
      if (
        !(error instanceof HostInternalReadError) ||
        error.code !== 'RANGE_TOO_LARGE'
      )
        throw error
      if (rows === 1)
        return problem(
          L({
            ko: `${top}행 하나가 Excel Hands의 한 번 읽기보다 크다. 열을 줄인 범위를 적는다. 예: \`${path}#${sheetText(from.sheet)}!A1:F20\``,
            en: `Row ${top} alone is larger than one read of Excel Hands. Give a range with fewer columns, for example \`${path}#${sheetText(from.sheet)}!A1:F20\``,
          }),
        )
      limit = size = Math.floor(rows / 2)
      continue
    }
    if (!stored || !shown) return unexpected()
    read.stored.push(...stored.rows)
    read.shown.push(...shown.rows)
    addFacts(read, [stored, shown])
    // A formula saved without a result can also come as an empty text.
    if (Number(stored.structured.formulaCells) > 0)
      read.noResult +=
        (Number(stored.structured.uncalculated) || 0) +
        stored.rows.flat().filter((value) => value === '').length
    read.dirty ||= stored.structured.dirty === true
    size = Math.max(
      1,
      Math.floor((AIMED_CHARS * rows) / Math.max(stored.chars, shown.chars)),
    )
    top += rows
    // The larger the sheet, the slower each read of it: say so early.
    const done = top - area.top
    const spent = Date.now() - started
    const left = area.bottom - top + 1
    if (++chunks > 2 && (spent / done) * left > 1.5 * (until - Date.now())) {
      const fits = Math.max(1, Math.floor((done * (until - started)) / spent))
      const header = headerOf(first ?? { area, read })
      return tooLong(path, from.sheet, area, header, Math.ceil(fits / 2))
    }
  }
  return read
}

/** The header of the sheet, if a range starts right below other rows. */
async function headerAbove(
  call: PluginCall,
  path: string,
  from: Probe,
  area: CellRange,
  until: number,
): Promise<CellRange | undefined> {
  const { extent } = from
  if (!extent || area.top <= extent.top) return undefined
  const part = async (top: number, bottom: number) => {
    const rows = { ...area, top, bottom }
    const read = await readCells(call, path, from, rows, until)
    return 'kind' in read ? undefined : { area: rows, read }
  }
  try {
    const above = await part(area.top - 1, area.top - 1)
    if (
      !above?.read.shown.flat().some((value) => value !== null && value !== '')
    )
      return undefined
    const head = await part(
      extent.top,
      Math.min(extent.bottom, extent.top + HEADER_ROWS - 1),
    )
    const header = head && headerOf(head)
    return header && header.top < area.top && header.bottom < area.bottom
      ? header
      : undefined
  } catch (error) {
    // The table itself was read; only this check failed.
    if (error instanceof HostInternalReadError) return undefined
    throw error
  }
}

async function readOnce(
  call: PluginCall,
  path: string,
  pick: string | undefined,
  until: number,
): Promise<TableAnswer> {
  const { sheet, ranges } = parsePick(pick)
  if (
    ranges?.some(
      (one) => one.left !== ranges[0].left || one.right !== ranges[0].right,
    )
  )
    return problem(
      L({
        ko: `함께 적는 범위는 열이 같아야 한다. 예: \`${path}#${sheet ?? ''}!A1:F1,A50:F90\``,
        en: `Ranges written together need the same columns, for example \`${path}#${sheet ?? ''}!A1:F1,A50:F90\``,
      }),
    )
  let found = await probe(call, path, sheet)
  if (!found) return unexpected()
  if (sheet === undefined && found.others.length) {
    const names = [found.sheet, ...found.others]
    if (found.others.length >= NAMED_SHEETS)
      return chooseSheet(path, names, true, ranges)
    const filled = found.extent ? [found] : []
    for (const name of found.others) {
      const other = await probe(call, path, name)
      if (!other) return unexpected()
      if (other.extent) filled.push(other)
    }
    if (filled.length > 1)
      return chooseSheet(
        path,
        filled.map((item) => item.sheet),
        false,
        ranges,
      )
    found = filled[0] ?? found
  }
  const { extent } = found
  if (!extent)
    return problem(
      L({
        ko: `"${found.sheet}" 시트에 값이 없다.`,
        en: `Sheet "${found.sheet}" has no values.`,
      }),
    )
  const areas = (ranges ?? [extent]).flatMap((one) => {
    const area = {
      top: Math.max(one.top, extent.top),
      left: Math.max(one.left, extent.left),
      bottom: Math.min(one.bottom, extent.bottom),
      right: Math.min(one.right, extent.right),
    }
    return area.top > area.bottom || area.left > area.right ? [] : [area]
  })
  if (!areas.length)
    return problem(
      L({
        ko: `그 범위에는 값이 없다. 값이 있는 범위는 ${rangeText(extent)}이다.`,
        en: `That range has no values. The values are in ${rangeText(extent)}.`,
      }),
    )
  const width = areas[0].right - areas[0].left + 1
  const cells =
    areas.reduce((sum, { top, bottom }) => sum + bottom - top + 1, 0) * width
  if (cells > TABLE_CELLS || width > CALL_CELLS)
    return problem(
      L({
        ko: `표가 너무 크다(${cells}칸, 상한 ${TABLE_CELLS}칸). 범위를 적어 나눠 읽는다. 예: \`${path}#${sheetText(found.sheet)}!A1:F2000\``,
        en: `The table is too large (${cells} cells, limit ${TABLE_CELLS}). Read it in ranges, for example \`${path}#${sheetText(found.sheet)}!A1:F2000\``,
      }),
    )
  const parts: { area: CellRange; read: Read }[] = []
  for (const area of areas) {
    const read = await readCells(call, path, found, area, until, parts[0])
    if ('kind' in read) return read
    parts.push({ area, read })
  }
  const { table, notes: valueNotes } = gridOf(parts)
  if (!table)
    return problem(
      L({
        ko: `"${found.sheet}" 시트의 그 범위에 값이 없다.`,
        en: `That range of sheet "${found.sheet}" has no values.`,
      }),
    )
  const [area] = areas
  if (table.headerRow < area.top || table.headerRow > area.bottom)
    return problem(
      L({
        ko: `첫 범위 ${rangeText(area)}에 값이 없다. 머리글 행을 첫 범위로 적는다.`,
        en: `The first range ${rangeText(area)} has no values. Write the header row as the first range.`,
      }),
    )
  const reads = parts.map(({ read }) => read)
  const noResult = reads.reduce((sum, read) => sum + read.noResult, 0)
  const hidden = reads.reduce((sum, read) => sum + read.hidden, 0)
  const notes = [...gridNotes(table), ...valueNotes]
  const header =
    areas.length > 1
      ? undefined
      : await headerAbove(call, path, found, area, until)
  if (header) {
    const rest = { ...area, top: Math.max(area.top, header.bottom + 1) }
    const example = `\`${path}#${sheetText(found.sheet)}!${rangesText([header, rest])}\``
    notes.push(
      L({
        ko: `범위의 바로 위 행에도 값이 있다. 표의 중간부터 읽었다면 자료 한 행이 머리글로 쓰인 것이다. 머리글 행을 앞에 함께 적는다. 예: ${example}`,
        en: `The row right above the range has values too. If the range starts inside a table, a row of data was taken for the header: write the header row in front, for example ${example}`,
      }),
    )
  }
  if (noResult)
    notes.push(
      L({
        ko: `결과가 빈 수식 칸이 ${noResult}개 있어 빈칸으로 넘겼다. 계산 결과가 저장되지 않은 파일이면 엑셀에서 열어 저장해야 채워진다.`,
        en: `${noResult} formula cells have an empty result and are blank. If the file was saved without results, opening and saving it in Excel fills them.`,
      }),
    )
  if (reads.some((read) => read.dirty))
    notes.push(
      L({
        ko: '이 통합 문서에 저장하지 않은 편집이 있다. 그 편집이 들어간 값을 읽었다.',
        en: 'The workbook has unsaved edits. The values read include them.',
      }),
    )
  if (hidden)
    notes.push(
      L({
        ko: `숨긴 행 ${hidden}개도 함께 읽었다.`,
        en: `${hidden} hidden rows were read as well.`,
      }),
    )
  return {
    kind: 'table',
    csv: table.csv,
    pick: `${sheetText(found.sheet)}${ranges ? `!${rangesText(ranges)}` : ''}`,
    notes,
  }
}

/** Reads one sheet, or one range of it, through Excel Hands `read_range`. */
export async function readSheetTable(
  call: PluginCall,
  path: string,
  pick: string | undefined,
  until: number,
): Promise<TableAnswer> {
  try {
    return await readOnce(call, path, pick, until)
  } catch (error) {
    if (!(error instanceof SheetChanged)) throw error
  }
  try {
    return await readOnce(call, path, pick, until)
  } catch (error) {
    if (!(error instanceof SheetChanged)) throw error
    return problem(
      L({
        ko: '읽는 동안 통합 문서가 계속 바뀌었다. 편집이 끝난 뒤 다시 실행한다.',
        en: 'The workbook kept changing while it was read. Run again after the editing is done.',
      }),
    )
  }
}
