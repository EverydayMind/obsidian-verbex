import { type ColumnFact, SCRIPT_LIMITS, type TableFact } from './protocol'

export type Cell = string | number | null
export type Table = { headers: string[]; rows: Cell[][]; fact: TableFact }
export type TooLarge = { tooLarge: { columns: number; rows: number } }

/** 1234, 1,234.5 or -0.5, but not 007: such a cell is a code, not a number. */
const NUMBER = /^[-+\u2212]?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)?(?:\.\d+)?$/
const TOTAL_LABELS = new Set(
  '합계 총계 소계 계 합 총합 total subtotal sum'
    .split(' ')
    .concat('grandtotal'),
)

/** The label of a total row, also in bold or spaced out: `**합 계**`. */
export function isTotalLabel(cell: string): boolean {
  return TOTAL_LABELS.has(
    cell
      .trim()
      .replace(/^\*\*(.*)\*\*$/, '$1')
      .replace(/\s/g, '')
      .toLowerCase(),
  )
}

/** Digits that a binary number holds for certain. */
export const SAFE_DIGITS = 15

/**
 * A cell as a number, when it is one and a binary number can hold every digit
 * of it: 9007199254740993 would come back as ...992, so it stays text.
 */
export function numberCell(cell: string): number | null {
  if (!/\d/.test(cell) || !NUMBER.test(cell)) return null
  const plain = cell.replace(/,/g, '').replace('\u2212', '-')
  const digits = plain.replace(/[-+.]/g, '').replace(/^0+/, '')
  return digits.length > SAFE_DIGITS ? null : Number(plain)
}

function delimiterOf(text: string, path = ''): string {
  let quoted = false
  const seen = { ',': 0, '\t': 0, ';': 0 }
  for (const char of text) {
    if (char === '"') quoted = !quoted
    else if (quoted) continue
    else if (char === '\n' || char === '\r') break
    else if (char in seen) seen[char as keyof typeof seen]++
  }
  if (seen['\t'] && /\.tsv$/i.test(path)) return '\t'
  const [best] = (Object.keys(seen) as (keyof typeof seen)[]).sort(
    (a, b) => seen[b] - seen[a],
  )
  return seen[best] ? best : ','
}

const QUOTE = 34
const LF = 10
const CR = 13

function splitRows(text: string, delimiter: string, stopAtBlank = false) {
  const rows: string[][] = []
  let emptyRows = 0
  const between = delimiter.charCodeAt(0)
  const cellEnd = (from: number) => {
    let at = from
    for (; at < text.length; at++) {
      const code = text.charCodeAt(at)
      if (code === between || code === LF || code === CR) break
    }
    return at
  }
  let row: string[] = []
  const endRow = () => {
    if (row.some((cell) => cell.trim() !== '')) rows.push(row)
    else if (rows.length && row.length > 1) emptyRows++
    row = []
  }
  let i = 0
  let rowStart = 0
  while (i <= text.length) {
    let cell = ''
    if (text.charCodeAt(i) === QUOTE) {
      i++
      for (;;) {
        const quote = text.indexOf('"', i)
        cell += text.slice(i, quote < 0 ? text.length : quote)
        i = quote < 0 ? text.length : quote + 1
        if (quote < 0 || text.charCodeAt(i) !== QUOTE) break
        cell += '"'
        i++
      }
    }
    // Characters behind a closing quote belong to the cell as well.
    const end = cellEnd(i)
    row.push(cell + text.slice(i, end))
    i = end + 1
    if (end >= text.length) break
    if (text.charCodeAt(end) === between) continue
    if (stopAtBlank && row.length === 1 && !text.slice(rowStart, end).trim())
      break
    if (text.charCodeAt(end) === CR && text.charCodeAt(i) === LF) i++
    endRow()
    rowStart = i
  }
  endRow()
  return { rows, emptyRows }
}

export function delimitedRows(text: string, path: string): string[][] {
  return splitRows(text.replace(/^\uFEFF/, ''), delimiterOf(text, path), true)
    .rows
}

function uniqueHeaders(row: string[]): {
  headers: string[]
  renamed: string[]
} {
  const names = row.map((name) => name.trim())
  const taken = new Set(names)
  const used = new Set<string>()
  const renamed: string[] = []
  const headers = names.map((name, index) => {
    if (name && !used.has(name)) {
      used.add(name)
      return name
    }
    let n = name ? 2 : index + 1
    while (taken.has(`${name}_${n}`) || used.has(`${name}_${n}`)) n++
    const next = `${name}_${n}`
    used.add(next)
    renamed.push(next)
    return next
  })
  return { headers, renamed }
}

/** Sums decimal numbers of up to 15 digits without losing one. */
class ExactSum {
  private scale = 0
  private units = BigInt(0)

  add(plain: string): void {
    const [whole, fraction = ''] = plain.split('.')
    if (fraction.length > this.scale) {
      this.units *= BigInt(`1${'0'.repeat(fraction.length - this.scale)}`)
      this.scale = fraction.length
    }
    const negative = whole.startsWith('-')
    const digits = whole.replace(/^[-+]/, '') + fraction.padEnd(this.scale, '0')
    this.units += negative ? -BigInt(digits || '0') : BigInt(digits || '0')
  }

  toString(): string {
    const negative = this.units < BigInt(0)
    const digits = String(negative ? -this.units : this.units).padStart(
      this.scale + 1,
      '0',
    )
    const at = digits.length - this.scale
    const fraction = digits.slice(at).replace(/0+$/, '')
    return `${negative ? '-' : ''}${digits.slice(0, at)}${fraction && `.${fraction}`}`
  }
}

const clip = (name: string) => name.slice(0, 100)
const ANY_COLUMN =
  /\bObject\.(?:keys|values|entries)\b|\bin\b|\.\.\.|\[\s*[\p{L}_$`]/u

/** Reads delimited text into rows, with facts that a script cannot see itself. */
export function readTable(
  text: string,
  code: string,
  path?: string,
): Table | TooLarge {
  const { rows: lines, emptyRows } = splitRows(
    text.replace(/^\uFEFF/, ''),
    delimiterOf(text, path),
  )
  const { headers, renamed } = uniqueHeaders(lines[0] ?? [])
  // Short rows are filled up: a wide header over many of them can grow a small
  // file a hundredfold, outside the memory that the engine counts.
  if (headers.length * lines.length > SCRIPT_LIMITS.cells)
    return { tooLarge: { columns: headers.length, rows: lines.length - 1 } }
  const named = headers.map((header) => code.includes(header))
  // A script that names no column may still go through all of them.
  const used =
    named.includes(true) || !ANY_COLUMN.test(code)
      ? named
      : headers.map(() => true)
  const columns = headers.map(
    (name): ColumnFact => ({
      name: clip(name),
      numbers: 0,
      blanks: 0,
      texts: 0,
    }),
  )
  const sums = headers.map(() => new ExactSum())
  const uneven = { rows: 0, first: 0 }
  const totals: TableFact['totals'] = []
  let fractions = false
  const rows = lines.slice(1).map((line, index) => {
    if (line.length !== headers.length) {
      uneven.rows++
      uneven.first ||= index + 1
    }
    let label: string | undefined
    const cells = headers.map((_, column): Cell => {
      const cell = (line[column] ?? '').trim()
      const fact = columns[column]
      if (!cell) {
        fact.blanks++
        return null
      }
      const value = numberCell(cell)
      if (value === null) {
        label ??= cell
        fact.texts++
        fact.sample ??= cell.slice(0, 40)
        return cell
      }
      fact.numbers++
      if (used[column] && !Number.isInteger(value)) fractions = true
      if (named[column])
        sums[column].add(cell.replace(/,/g, '').replace('\u2212', '-'))
      return value
    })
    if (label !== undefined && totals.length < 5 && isTotalLabel(label))
      totals.push({ row: index + 1, label })
    return cells
  })
  return {
    headers,
    rows,
    fact: {
      path,
      rows: rows.length,
      headers: headers.slice(0, 30).map(clip),
      columns: columns
        .map((fact, column) =>
          fact.numbers ? { ...fact, sum: sums[column].toString() } : fact,
        )
        .filter((_, column) => named[column])
        .slice(0, 8),
      totals,
      renamed: renamed.slice(0, 5).map(clip),
      uneven,
      emptyRows,
      fractions,
    },
  }
}
