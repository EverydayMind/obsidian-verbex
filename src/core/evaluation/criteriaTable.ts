export type GridCell = {
  row: number
  col: number
  rowSpan: number
  colSpan: number
  text: string
  paragraphCount: number
  clipped?: boolean
}
export type GridTable = {
  index: number
  nested: boolean
  partial?: boolean
  cells: GridCell[]
  rowCount: number
  colCount: number
  address: { section: number; paragraph: number }
}
const roles = {
  label: /평가항목|세부|항목|criteri(on|a)|item|detail/i,
  max: /배점|maximum|max\.?\s*(points?|score|marks?)|weight|allocation|^points?$/i,
  score: /점수|등급|score|grade|rating|marks?/i,
  group: /구분|category|group|classification/i,
}
type Role = keyof typeof roles
const value = (c: GridCell) => c.text.trim()
const confidence = (n: number) => (n === 1 ? 'unique' : n ? 'multiple' : 'none')
const total = /^(합계|소계|총계|총점|(?:sub|grand)?total|totalscore)$/i
const compact = (c: GridCell) => value(c).replace(/\s/g, '')

function analyze(table: GridTable, selection: Partial<Record<Role, number>>) {
  const headers = table.cells.filter((c) => c.row < 3)
  // A first data row can still fall in the three-row header search window.
  const pointsColumns = headers.filter(
    (h) => h.colSpan === 1 && roles.max.test(compact(h)),
  )
  const firstData = Math.min(
    3,
    ...headers
      .filter(
        (c) =>
          /^\d+(?:\.\d+)?$/.test(value(c)) &&
          pointsColumns.some((h) => h.col === c.col && h.row < c.row),
      )
      .map((c) => c.row),
  )
  function choices(role: Role) {
    const cells = headers.filter(
      (c) =>
        c.row < firstData &&
        c.colSpan === 1 &&
        !c.clipped &&
        roles[role].test(compact(c)) &&
        !(role === 'score' && roles.max.test(compact(c))),
    )
    const cols = [...new Set(cells.map((c) => c.col))]
    const chosen = selection[role] ?? (cols.length === 1 ? cols[0] : undefined)
    return {
      cols,
      confidence: confidence(cols.length),
      header: cells.filter((c) => c.col === chosen).at(-1),
    }
  }
  const columns = {
    label: choices('label'),
    max: choices('max'),
    score: choices('score'),
    group: choices('group'),
  }
  const { label, max, score, group } = columns
  const counts = new Map<string, number>()
  for (const c of table.cells)
    counts.set(value(c), (counts.get(value(c)) ?? 0) + 1)
  function addressable(c: GridCell) {
    return (
      !c.clipped &&
      c.colSpan === 1 &&
      !!value(c) &&
      Array.from(value(c)).length <= 1000 &&
      headers.filter((h) => value(h) === value(c)).length === 1
    )
  }
  function rowFacts(row: number, cells: GridCell[]) {
    const target = cells.find((c) => c.col === score.header?.col)
    const single = target?.rowSpan === 1 && target.colSpan === 1
    const matchCells = cells.filter(
      (c) =>
        c.rowSpan === 1 &&
        c.colSpan === 1 &&
        !c.clipped &&
        value(c) &&
        Array.from(value(c)).length <= 1000 &&
        counts.get(value(c)) === 1,
    )
    let match
    for (const cell of matchCells.sort(
      (a, b) =>
        Number(b.col === label.header?.col) -
        Number(a.col === label.header?.col),
    )) {
      const header = headers.find(
        (h) =>
          h.col === cell.col &&
          h.row + h.rowSpan <= row &&
          addressable(h) &&
          (Object.values(columns).some((role) => role.header === h) ||
            h.row === max.header?.row),
      )
      if (header && cell.col !== score.header?.col) {
        match = { column: value(header), equals: value(cell) }
        break
      }
    }
    const reasons: string[] = []
    if (table.nested) reasons.push('nested')
    if (table.partial) reasons.push('partial')
    if (!match) reasons.push('no_unique_match')
    if (
      !score.header ||
      !addressable(score.header) ||
      score.header.row + score.header.rowSpan > row
    )
      reasons.push('score_header')
    if (!single) reasons.push('score_cell')
    if (target && (target.paragraphCount !== 1 || target.clipped))
      reasons.push('score_content')
    const category = table.cells.find(
      (c) =>
        c.col === group.header?.col && c.row <= row && c.row + c.rowSpan > row,
    )
    return {
      row,
      group: category && value(category),
      match,
      scoreCell: target,
      singleScoreCell: single,
      scoreColumn: score.header && value(score.header),
      autoRecordable: !reasons.length,
      reasons,
    }
  }
  const rows = [...new Set(table.cells.map((c) => c.row))]
    .sort((a, b) => a - b)
    .flatMap((row) => {
      const cells = table.cells.filter((c) => c.row === row)
      const sum = cells.find((c) => total.test(compact(c)))
      const points = cells.find(
        (c) =>
          max.cols.includes(c.col) &&
          (!max.header || c.col === max.header.col) &&
          !c.clipped &&
          /^\d+(?:\.\d+)?$/.test(value(c)),
      )
      if (!sum && !points) return []
      const item = sum ?? cells.find((c) => c.col === label.header?.col)
      return [
        {
          ...rowFacts(row, cells),
          label: item && value(item),
          max: points && Number(value(points)),
          total: !!sum,
        },
      ]
    })
  return {
    index: table.index,
    columns,
    criteria: rows.filter((r) => !r.total),
    totals: rows.filter((r) => r.total),
  }
}
export function criteriaTables(
  tables: readonly GridTable[],
  selection: Partial<Record<Role, number>> = {},
) {
  const candidates = tables
    .map((t) => analyze(t, selection))
    .filter((t) => t.criteria.length && t.columns.label.cols.length)
  return { confidence: confidence(candidates.length), candidates }
}
