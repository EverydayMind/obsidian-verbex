import { L } from '../../i18n/modelText'

/** A cell as Excel Hands gives it: the stored value, or what the screen shows. */
export type SheetValue = string | number | boolean | null

export type CellRange = {
  top: number
  left: number
  bottom: number
  right: number
}

const ADDRESS = /^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i

export function columnLetter(col: number): string {
  let text = ''
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26))
    text = String.fromCharCode(65 + ((n - 1) % 26)) + text
  return text
}

const columnIndex = (letters: string) =>
  [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

export function parseCellRange(text: string): CellRange | undefined {
  const match = ADDRESS.exec(text.trim())
  if (!match) return undefined
  const [, c1, r1, c2 = c1, r2 = r1] = match
  const rows = [Number(r1), Number(r2)]
  const cols = [columnIndex(c1), columnIndex(c2)]
  if (!rows[0] || !rows[1]) return undefined
  return {
    top: Math.min(...rows),
    left: Math.min(...cols),
    bottom: Math.max(...rows),
    right: Math.max(...cols),
  }
}

export function rangeText({ top, left, bottom, right }: CellRange): string {
  const start = `${columnLetter(left)}${top}`
  const end = `${columnLetter(right)}${bottom}`
  return start === end ? start : `${start}:${end}`
}

/** A number as Excel writes it: 15 significant digits and no exponent. */
export function plainNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  const text = String(Number(value.toPrecision(15)))
  const [mantissa, exponent] = text.split('e')
  if (!exponent) return text
  const sign = mantissa.startsWith('-') ? '-' : ''
  const [whole, fraction = ''] = mantissa.replace('-', '').split('.')
  const digits = whole + fraction
  const point = whole.length + Number(exponent)
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`
  return point >= digits.length
    ? sign + digits + '0'.repeat(point - digits.length)
    : `${sign}${digits.slice(0, point)}.${digits.slice(point)}`
}

const SHOWN_NUMBER = /(?:\d+(?:,\d{3})*)?\.\d+|\d+(?:,\d{3})*/g
/** Signs and brackets of a negative amount, and spaces. */
const SIGNS = /[-+−△▲()\s]/g

type Shown =
  | { pass: 'percent' }
  | { pass: 'shown' }
  /** `by`: the powers of ten by which the screen may have divided the number. */
  | { pass: 'stored'; marks: string[]; by: number[] }

const SCALES = [0, 3, 6, 9]

const near = (shown: number, stored: number, decimals: number) =>
  Math.abs(shown - stored) <=
  0.5 * 10 ** -decimals * (1 + 1e-9) + stored * 1e-12

/** How the screen's text relates to the stored number. */
function compare(value: number, shown: string): Shown {
  const text = shown.trim()
  // An accounting format shows zero as a dash, with or without a currency.
  if (value === 0 && /^[₩$€¥£]?\s*-?$/.test(text))
    return { pass: 'stored', marks: [], by: SCALES }
  const runs = text.match(SHOWN_NUMBER)
  // Dates, times, fractions and codes such as 0012 keep their text.
  if (runs?.length !== 1 || /^0\d/.test(runs[0])) return { pass: 'shown' }
  const plain = runs[0].replace(/,/g, '')
  const number = Number(plain)
  const decimals = plain.split('.')[1]?.length ?? 0
  const stored = Math.abs(value)
  if (text.includes('%') && near(number, stored * 100, decimals))
    return { pass: 'percent' }
  const by = SCALES.filter((k) => near(number, stored / 10 ** k, decimals))
  if (by.includes(0)) {
    const rest = text.replace(runs[0], '').replace(SIGNS, '')
    return {
      pass: 'stored',
      by,
      marks: [
        ...(rest ? [`"${rest}"`] : []),
        ...(runs[0].includes(',') ? [L({ ko: '쉼표', en: 'commas' })] : []),
        ...(plainNumber(stored) !== plainNumber(number)
          ? [L({ ko: '반올림', en: 'rounding' })]
          : []),
      ],
    }
  }
  return by.length ? { pass: 'stored', marks: [], by } : { pass: 'shown' }
}

const textOf = (value: SheetValue) =>
  value === null
    ? ''
    : typeof value === 'boolean'
      ? value
        ? 'TRUE'
        : 'FALSE'
      : typeof value === 'number'
        ? plainNumber(value)
        : value

/**
 * Picks one text for every cell from the stored and the shown values, two grids
 * of the same size. `firstColumn` is the sheet column of the first cell.
 */
export function sheetValues(
  stored: readonly (readonly SheetValue[])[],
  shown: readonly (readonly SheetValue[])[],
  firstColumn = 1,
): { cells: string[][]; notes: string[] } {
  const marks = new Map<number, Set<string>>()
  const percents = new Set<number>()
  const units = new Map<number, number[]>()
  const scaled = new Set<number>()
  const cells = stored.map((row, r) =>
    row.map((value, c) => {
      const seen = shown[r]?.[c] ?? null
      if (typeof value !== 'number' || typeof seen !== 'string')
        return textOf(value)
      const found = compare(value, seen)
      if (found.pass === 'percent') {
        percents.add(c)
        return `${plainNumber(value * 100)}%`
      }
      if (found.pass === 'shown') return seen
      if (!found.by.includes(0)) scaled.add(c)
      units.set(
        c,
        (units.get(c) ?? SCALES).filter((k) => found.by.includes(k)),
      )
      for (const mark of found.marks)
        marks.set(c, (marks.get(c) ?? new Set()).add(mark))
      return plainNumber(value)
    }),
  )
  // The whole column takes the unit of the screen, which its header names, but
  // only if one unit fits every number of it.
  const divided = [...scaled].flatMap((c) => {
    const [k, other] = units.get(c) ?? []
    if (!k || other) return []
    cells.forEach((row, r) => {
      const value = stored[r][c]
      if (typeof value === 'number') row[c] = plainNumber(value / 10 ** k)
    })
    return [[c, 10 ** k] as const]
  })
  const unclear = [...scaled].filter((c) => !divided.some(([d]) => d === c))
  const names = (columns: Iterable<number>) =>
    [...columns]
      .sort((a, b) => a - b)
      .map((c) => columnLetter(firstColumn + c))
      .join(', ')
  const notes: string[] = []
  const removed = [...marks]
    .filter(([c]) => !scaled.has(c))
    .sort(([a], [b]) => a - b)
    .map(([c, found]) => `${names([c])} = ${[...found].join('·')}`)
    .join('; ')
  if (removed)
    notes.push(
      L({
        ko: `저장된 수를 넘겼다. 화면에만 있는 표시(열 = 표시): ${removed}`,
        en: `Stored numbers are passed. Shown only on screen (column = mark): ${removed}`,
      }),
    )
  if (percents.size)
    notes.push(
      L({
        ko: `${names(percents)}열의 백분율은 12.3% 같은 글이다. 계산하려면 %를 떼고 100으로 나눈다.`,
        en: `Percentages in column ${names(percents)} are text such as 12.3%. To calculate, remove % and divide by 100.`,
      }),
    )
  for (const [c, by] of divided)
    notes.push(
      L({
        ko: `${names([c])}열은 화면에 ${by.toLocaleString('en-US')}으로 나눈 수로 보인다. 저장된 수를 똑같이 나눠 반올림하지 않고 넘겼다.`,
        en: `Column ${names([c])} is shown divided by ${by.toLocaleString('en-US')}. The stored numbers are passed divided the same way, not rounded.`,
      }),
    )
  if (unclear.length)
    notes.push(
      L({
        ko: `${names(unclear)}열에는 천 단위 등으로 줄여 보이는 칸이 있으나 열 전체의 단위가 하나로 정해지지 않아 저장된 수를 그대로 넘겼다.`,
        en: `Column ${names(unclear)} has cells shown scaled, for example in thousands, but no single unit fits the whole column, so the stored numbers are passed as they are.`,
      }),
    )
  return { cells, notes }
}
