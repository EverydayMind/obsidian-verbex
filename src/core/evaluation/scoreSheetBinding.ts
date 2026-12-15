import { criteriaTables } from './criteriaTable'
import type { Confirmed, Inspection, Selection, Table } from './evaluationJob'
import { structure } from './evaluationReview'

export type Operation = { id: string } & (
  | {
      op: 'table_set'
      table: { header_contains: string[] }
      match: { column: string; equals: string }
      set: { column: string; text: string }[]
      overwrite?: true
    }
  | {
      op: 'insert_after'
      anchor: { text_equals: string }
      paragraphs: string[]
    }
)

export function scoreSheetBinding(
  table: Table,
  selection: Selection,
  values: Confirmed,
  places: number,
) {
  const operations: Operation[] = []
  const manual: {
    row: number
    label?: string
    score?: string
    reason?: 'subtotal'
  }[] = []
  const cells: {
    row: number
    col: number
    expected: string
    before: string
  }[] = []
  const rows = [...table.criteria, ...table.totals]
  for (const row of rows) {
    if (
      row.total &&
      /^(소계|subtotal)$/i.test(row.label?.replace(/\s/g, '') ?? '')
    ) {
      manual.push({ row: row.row, label: row.label, reason: 'subtotal' })
      continue
    }
    const points = row.total
      ? values.total
      : values.rows.find((v) => v.row === row.row)?.score
    if (points === undefined) throw new Error('missing_score')
    const score = points.toFixed(places)
    const { match, scoreColumn: column, scoreCell: cell } = row
    if (!row.autoRecordable || !match || !column || !cell) {
      manual.push({ row: row.row, label: row.label, score })
      continue
    }
    cells.push({
      row: row.row,
      col: cell.col,
      before: cell.text,
      expected: score,
    })
    operations.push({
      id: 'row' + String(row.row),
      op: 'table_set',
      table: { header_contains: [match.column, column] },
      match,
      set: [{ column, text: score }],
      ...(cell.text ? { overwrite: true } : {}),
    })
  }
  const paragraphs = selection.anchor
    ? values.opinion.split(/\r\n?|\n/).filter((p) => p.trim())
    : []
  const invalid =
    paragraphs.length > 50 ||
    paragraphs.some((p) =>
      Array.from(p).some(
        (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
      ),
    )
  if (selection.anchor && paragraphs.length && !invalid)
    operations.push({
      id: 'opinion',
      op: 'insert_after',
      anchor: { text_equals: selection.anchor.text },
      paragraphs,
    })
  const plans: Operation[][] = []
  for (let i = 0; i < operations.length; i += 20)
    plans.push(operations.slice(i, i + 20))
  return { manual, cells, plans, invalid, paragraphs }
}

export type Binding = ReturnType<typeof scoreSheetBinding>
export function resumeCheck(
  grid: Inspection,
  selection: Selection,
  binding: Binding,
  count: number,
) {
  const operations = binding.plans.slice(0, count).flat()
  const opinion = operations.find((op) => op.op === 'insert_after')
  const cells = binding.cells.slice(0, operations.length - Number(!!opinion))
  const check = compareSheet(grid, selection, {
    ...binding,
    cells,
    paragraphs: opinion?.paragraphs ?? [],
  })
  if (check.opinion === 'outside_window') return 'changed'
  if (check.matched) return 'intact'
  const table = grid.tables.find((t) => t.index === selection.index)
  if (!table || !operations.length || count > binding.plans.length)
    return 'changed'
  for (const { row, col, before } of cells) {
    const cell = table.cells.find((c) => c.row === row && c.col === col)
    if (!cell || cell.clipped || cell.text.trim() !== before.trim())
      return 'changed'
  }
  if (opinion) {
    const { anchor } = selection
    if (!anchor || check.paragraph !== 1) return 'changed'
    const index = table.following.findIndex((p) => sameAnchor(anchor, p))
    const next = table.following[index + 1]
    if (
      next &&
      (next.section !== anchor.section ||
        next.paragraph !== anchor.paragraph + 1 ||
        next.text.trim() === opinion.paragraphs[0].trim())
    )
      return 'changed'
  }
  return 'lost'
}
function sameAnchor(
  a: NonNullable<Selection['anchor']>,
  b: NonNullable<Selection['anchor']>,
) {
  return (
    !b.clipped &&
    a.section === b.section &&
    a.paragraph === b.paragraph &&
    a.text === b.text
  )
}
export function copyTable(
  grid: Inspection,
  selection: Selection,
  original: Table,
) {
  const anchor = selection.anchor
  const t = grid.tables.find((x) => x.index === selection.index)
  if (
    !t ||
    t.partial ||
    t.nested ||
    (anchor && !t.following.some((p) => sameAnchor(anchor, p)))
  )
    return
  const copy = criteriaTables([t], selection.columns).candidates[0]
  if (copy && structure(original) === structure(copy)) return copy
}

export function compareSheet(
  grid: Inspection,
  selection: Selection,
  binding: Binding,
) {
  const t = grid.tables.find((x) => x.index === selection.index)
  const mismatches = binding.cells.flatMap(({ row, col, expected }) => {
    const cell = t?.cells.find((c) => c.row === row && c.col === col)
    return !cell?.clipped && cell?.text.trim() === expected
      ? []
      : [{ row, col, expected, actual: cell?.text ?? null }]
  })
  const { anchor } = selection
  const following = t?.following ?? []
  let opinion: 'none' | 'matched' | 'outside_window' | 'mismatch' = 'none'
  let paragraph: number | undefined
  if (anchor) {
    const index = following.findIndex((p) => sameAnchor(anchor, p))
    opinion = index < 0 ? 'mismatch' : 'matched'
    if (index >= 0)
      for (const [i, text] of binding.paragraphs.entries()) {
        const next = following[index + i + 1]
        if (!next || next.clipped) {
          opinion =
            next?.clipped || grid.truncated || following.length >= 5
              ? 'outside_window'
              : 'mismatch'
        } else if (
          next.text.trim() !== text.trim() ||
          next.section !== anchor.section ||
          next.paragraph !== anchor.paragraph + i + 1
        )
          opinion = 'mismatch'
        if (opinion !== 'matched') {
          paragraph = i + 1
          break
        }
      }
  }
  return {
    mismatches,
    opinion,
    paragraph,
    matched: !!t && !mismatches.length && opinion !== 'mismatch',
  }
}
