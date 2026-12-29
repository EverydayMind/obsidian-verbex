import { isTotalLabel, numberCell } from '../script/tables'

import type { SourceTable } from './readTables'

type Row = { key: string; values: string[] }
type DifferentRow = {
  key: string
  cells: { column: number; a: string; b: string }[]
}

/** A column that was not compared and has one value in nearly all rows: the few rows with another value. */
export type OddRows = {
  side: 'A' | 'B'
  column: number
  rows: number
  usual: string
  usualRows: number
  blankRows: number
  others: { key: string; value: string; inBoth: boolean }[]
}

export type TableComparison = {
  key: [number, number]
  overlap: number
  paired: number
  columns: [number, number][]
  onlyA: Row[]
  onlyB: Row[]
  different: DifferentRow[]
  duplicates: string[]
  /** Rows of A and of B that have no value in the key column. */
  blank: [number, number]
  odd: OddRows[]
}

type Key = string | number
type Column = {
  index: number
  header: string
  numeric: boolean
  periodOnly: boolean
  keys: Map<Key, number[]>
  eligible: boolean
}

const PERIOD_MARKS =
  /상반기|하반기|분기|반기|주차|[년월일주]|(?<!\p{L})(?:[qwh](?=\d)|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?!\p{L}))/giu
const columnCache = new WeakMap<SourceTable, Column[]>()

function columnsOf(table: SourceTable): Column[] {
  const cached = columnCache.get(table)
  if (cached) return cached
  const columns = table.header.flatMap((header, index) => {
    const cells = table.rows.map((row) => row[index])
    const values = cells.filter(Boolean)
    const numbers = values.map(numberCell)
    const counted = numbers.filter((value) => value !== null)
    const start = counted[0]
    // Only the rows after the last number, like a total row, can have a word here.
    if (
      counted.length >= 3 &&
      counted.length * 5 >= cells.length * 4 &&
      (start === 0 || start === 1) &&
      counted.every((_, i) => numbers[i] === start + i)
    )
      return []
    const numeric = counted.length * 2 > values.length
    const keys = new Map<Key, number[]>()
    let populated = 0
    cells.forEach((value, i) => {
      if (!value) return
      const key = (numeric ? numbers[populated] : null) ?? value
      populated++
      const seen = keys.get(key)
      if (seen) seen.push(i)
      else keys.set(key, [i])
    })
    const singletons = [...keys.values()].filter((rows) => rows.length === 1)
    return [
      {
        index,
        header,
        numeric,
        periodOnly:
          values.filter(
            (value) => !/\p{L}/u.test(value.replace(PERIOD_MARKS, '')),
          ).length *
            5 >=
          values.length * 4,
        keys,
        eligible:
          values.length * 5 >= table.rows.length * 4 &&
          singletons.length * 5 >= values.length * 4,
      },
    ]
  })
  columnCache.set(table, columns)
  return columns
}

const sameHeader = (a: Column, b: Column) =>
  a.header !== '' && a.header === b.header

function matchingColumns(a: Column[], b: Column[], minimum: number) {
  let best: { a: Column; b: Column; overlap: number } | undefined
  for (const numeric of [false, true]) {
    const byKey = new Map<Key, Column[]>()
    for (const column of b.filter((c) => c.eligible && c.numeric === numeric)) {
      for (const key of column.keys.keys()) {
        const seen = byKey.get(key)
        if (seen) seen.push(column)
        else byKey.set(key, [column])
      }
    }
    for (const left of a.filter((c) => c.eligible && c.numeric === numeric)) {
      const overlaps = new Map<Column, number>()
      for (const key of left.keys.keys())
        for (const right of byKey.get(key) ?? [])
          overlaps.set(right, (overlaps.get(right) ?? 0) + 1)
      for (const [right, overlap] of overlaps) {
        if (overlap < minimum) continue
        const equal = sameHeader(left, right)
        const bestEqual = best && sameHeader(best.a, best.b)
        if (
          !best ||
          overlap > best.overlap ||
          (overlap === best.overlap &&
            (equal !== bestEqual
              ? equal
              : left.index === best.a.index && right.index < best.b.index))
        )
          best = { a: left, b: right, overlap }
      }
    }
    if (best) return best
  }
  return undefined
}

function sameValue(a: string, b: string): boolean {
  if (a === b) return true
  if (a.endsWith('%') && b.endsWith('%')) {
    a = a.slice(0, -1).trimEnd()
    b = b.slice(0, -1).trimEnd()
  }
  const value = numberCell(a)
  return value !== null && value === numberCell(b)
}

type PairedRows = { key: string; a: string[]; b: string[] }[]

function comparedColumns(a: Column[], b: Column[], rows: PairedRows) {
  const used = new Set<Column>()
  const pairs = new Map<Column, Column>()
  for (const byHeader of [true, false]) {
    for (const left of a) {
      if (pairs.has(left) || (!byHeader && !rows.length)) continue
      let best: Column | undefined
      let bestMatches = byHeader ? -1 : Math.ceil(rows.length / 2) - 1
      for (const right of b) {
        if (used.has(right) || (byHeader && !sameHeader(left, right))) continue
        const matches = rows.filter(
          (row) =>
            row.a[left.index] &&
            sameValue(row.a[left.index], row.b[right.index]),
        ).length
        if (matches <= bestMatches) continue
        best = right
        bestMatches = matches
      }
      if (!best) continue
      used.add(best)
      pairs.set(left, best)
    }
  }
  return a.flatMap((left): [number, number][] => {
    const right = pairs.get(left)
    return right ? [[left.index, right.index]] : []
  })
}

const MOST_ODD_ROWS = 5

/**
 * "The other rows are equal" was taken for the whole row: a guest list was reported as the same for a person whose
 * reply, in a column that only the other table has, was a refusal.
 */
function oddRows(
  side: OddRows['side'],
  table: SourceTable,
  key: Column,
  otherKey: Column,
  compared: number[],
): OddRows[] {
  const inBoth = new Set(
    [...key.keys].flatMap(([value, rows]) =>
      otherKey.keys.has(value) ? rows : [],
    ),
  )
  // A total row stands for no one.
  const rows = table.rows.flatMap((row, i) =>
    isTotalLabel(row.find(Boolean) ?? '') ? [] : [{ row, i }],
  )
  return columnsOf(table).flatMap(({ index }) => {
    if (index === key.index || compared.includes(index)) return []
    const counts = new Map<string, number>()
    for (const { row } of rows)
      counts.set(row[index], (counts.get(row[index]) ?? 0) + 1)
    const [usual, usualRows] = [...counts].reduce(
      (best, entry) => (entry[1] > best[1] ? entry : best),
      ['', 0],
    )
    const others = rows.filter(({ row }) => row[index] && row[index] !== usual)
    if (
      usualRows * 4 < rows.length * 3 ||
      !others.length ||
      others.length > MOST_ODD_ROWS
    )
      return []
    return [
      {
        side,
        column: index,
        rows: rows.length,
        usual,
        usualRows,
        blankRows: usual ? (counts.get('') ?? 0) : 0,
        others: others.map(({ row, i }) => ({
          key: row[key.index],
          value: row[index],
          inBoth: inBoth.has(i),
        })),
      },
    ]
  })
}

export function compareTables(
  a: SourceTable,
  b: SourceTable,
): TableComparison | undefined {
  const minimum = Math.min(a.rows.length, b.rows.length) / 2
  const match = matchingColumns(columnsOf(a), columnsOf(b), minimum)
  if (!match) return undefined
  const comparison = compareBy(a, b, match)
  if (comparison) return comparison
  // The rows only share their periods. Another column can still name them.
  const [left, right] = [a, b].map((table) =>
    columnsOf(table).filter((column) => !column.periodOnly),
  )
  const other = matchingColumns(left, right, minimum)
  return other && compareBy(a, b, other)
}

function compareBy(
  a: SourceTable,
  b: SourceTable,
  { a: keyA, b: keyB, overlap }: { a: Column; b: Column; overlap: number },
): TableComparison | undefined {
  const duplicates = new Map<Key, string>()
  const paired: PairedRows = []
  const unpaired = (
    table: SourceTable,
    own: Column,
    other: Column,
    fromA: boolean,
  ) => {
    const only: Row[] = []
    for (const [key, indices] of own.keys) {
      const row = table.rows[indices[0]]
      const label = row[own.index]
      const peer = other.keys.get(key) ?? []
      if (indices.length > 1 || peer.length > 1) {
        if (!duplicates.has(key)) duplicates.set(key, label)
      } else if (!peer.length) only.push({ key: label, values: row })
      else if (fromA) paired.push({ key: label, a: row, b: b.rows[peer[0]] })
    }
    return only
  }
  const onlyA = unpaired(a, keyA, keyB, true)
  const onlyB = unpaired(b, keyB, keyA, false)
  const columns = comparedColumns(
    columnsOf(a).filter((column) => column !== keyA),
    columnsOf(b).filter((column) => column !== keyB),
    paired,
  )
  if (
    (keyA.periodOnly || keyB.periodOnly) &&
    !columns.some(([i, j]) => {
      const matches = paired.filter(
        (row) => row.a[i] && sameValue(row.a[i], row.b[j]),
      )
      return matches.length > 0 && matches.length * 2 >= paired.length
    })
  )
    return undefined
  const different = paired.flatMap((row) => {
    const cells = columns.flatMap(([i, j], column) =>
      sameValue(row.a[i], row.b[j])
        ? []
        : [{ column, a: row.a[i], b: row.b[j] }],
    )
    return cells.length ? [{ key: row.key, cells }] : []
  })
  return {
    key: [keyA.index, keyB.index],
    overlap,
    paired: paired.length,
    columns,
    onlyA: onlyA.map((row) => ({
      ...row,
      values: columns.map(([i]) => row.values[i]),
    })),
    onlyB: onlyB.map((row) => ({
      ...row,
      values: columns.map(([, j]) => row.values[j]),
    })),
    different,
    duplicates: [...duplicates.values()],
    blank: [
      a.rows.filter((row) => !row[keyA.index]).length,
      b.rows.filter((row) => !row[keyB.index]).length,
    ],
    odd: [
      ...oddRows(
        'A',
        a,
        keyA,
        keyB,
        columns.map(([i]) => i),
      ),
      ...oddRows(
        'B',
        b,
        keyB,
        keyA,
        columns.map(([, j]) => j),
      ),
    ],
  }
}
