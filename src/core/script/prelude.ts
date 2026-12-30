/**
 * Runs inside the sandbox before the script. It is bundled on its own and
 * evaluated there as text; nothing in the app imports it.
 */
import DecimalJs from 'decimal.js'

import {
  type Arithmetic,
  type JoinFact,
  type KeyFact,
  type ScriptLocale,
  TABLE_PATH,
} from './protocol'

type Row = Record<string, unknown>
type Host = {
  read: (path: string) => string
  list: (folder: string) => string
  table: (text: string) => string
  log: (line: string) => void
  miss: (column: string) => void
  locale: ScriptLocale
}
export type Finished = {
  value: string
  stopped: boolean
  invalid: string[]
  empty: 'none' | 'undefined' | 'empty'
  arithmetic: Omit<Arithmetic, 'state'> & {
    decimal: boolean
    fraction: boolean
  }
  joins: JoinFact[]
  matched: string[]
  skipped: number
  zeroUnit: boolean
}
type Shared = Record<string, unknown> & {
  __host?: Host
  __finish?: (value: unknown) => string
}

const shared = globalThis as unknown as Shared
const { __host: host } = shared as unknown as { __host: Host }
delete shared.__host
const L = (pair: Record<ScriptLocale, string>) => pair[host.locale]

const isNumber = Number.isInteger
const words = (list: string) => list.split(' ')
const COMPARING = words(
  'cmp comparedTo eq equals lt lessThan lte lessThanOrEqualTo gt greaterThan gte greaterThanOrEqualTo',
)
const OTHER_NUMBER = new Set([
  ...words('plus add minus sub times mul div dividedBy mod modulo pow toPower'),
  ...COMPARING,
  'toNearest',
])
const toJson = JSON.stringify
const own = {
  ...rounding(),
  abs: Math.abs,
  max: Math.max,
  min: Math.min,
}
const textOf: (value: unknown) => string = String
function rounding() {
  const { round, floor, ceil, trunc } = Math
  return { round, floor, ceil, trunc }
}
const { toFixed, toPrecision } = Number.prototype as unknown as Record<
  'toFixed' | 'toPrecision',
  (this: number, digits?: number) => string
>
const { sort, toSorted } = Array.prototype as unknown as Record<
  'sort' | 'toSorted',
  (this: unknown[], compare?: Compare) => unknown[]
>
type Compare = (a: unknown, b: unknown) => unknown

/** Half up, 40 digits, never 1e+21. */
const DIGITS = 40
const D = DecimalJs.clone({
  precision: DIGITS,
  rounding: DecimalJs.ROUND_HALF_UP,
  toExpNeg: -9e15,
  toExpPos: 9e15,
})
type D = DecimalJs

/**
 * Digits that a calculation keeps. Those behind them are left over from a
 * quotient or a root that had to be cut: 100 / 3 * 3 is 100, and what is below
 * 1 must not be cut from 99.99999.
 */
const KEPT = 34
const settle = (value: D): D =>
  value.precision() > KEPT ? value.toSignificantDigits(KEPT) : value
const SETTLED = new Set([
  ...COMPARING,
  ...words(
    'ceil floor round trunc truncated toDecimalPlaces toDP toFixed toNearest mod modulo divToInt dividedToIntegerBy isInteger isInt',
  ),
])

const seen = {
  decimal: false,
  fraction: false,
  converted: 0,
  rounded: new Map<string, number>(),
  joins: [] as JoinFact[],
  tables: false,
  matched: new Set<string>(),
  skipped: 0,
  units: new Set<string>(),
}

/** Noise of a binary fraction shows from the 16th digit on: 1998.9999999999998. */
function noisy(value: number): boolean {
  return (
    Number.isFinite(value) &&
    !isNumber(value) &&
    Number(toPrecision.call(value, 15)) !== value
  )
}

const shown = (value: unknown): string => {
  if (typeof value === 'string') return toJson(value.slice(0, 40))
  if (value instanceof D) return value.toString()
  if (typeof value === 'object' && value !== null)
    return Array.isArray(value)
      ? L({ ko: '배열', en: 'an array' })
      : L({ ko: '객체', en: 'an object' })
  return String(value)
}

/** Any value that stands for a number, as a decimal one. */
function decimal(value: unknown, from: string): D {
  seen.decimal = true
  return exact(value, from)
}
function exact(value: unknown, from: string): D {
  if (value instanceof D) return value
  if (typeof value === 'number' && !Number.isNaN(value)) {
    if (noisy(value)) seen.converted++
    return new D(value)
  }
  if (typeof value === 'bigint') return new D(String(value))
  if (typeof value === 'string') {
    const text = value.trim().replace('\u2212', '-')
    if (
      /^[-+]?(\d+|\d{1,3}(,\d{3})+)?(\.\d+)?(e[-+]?\d+)?$/i.test(text) &&
      /\d/.test(text)
    )
      return new D(text.replace(/,/g, ''))
  }
  throw new TypeError(
    `${from}: ${shown(value)} ${L({ ko: '값은 수가 아닙니다. 열 이름이 맞는지, 빈칸이나 글자가 든 칸인지 확인하세요.', en: 'is not a number. Check the column name, and whether the cell is empty or holds text.' })}`,
  )
}

// a + b would join the digits of two decimal values, and a < b compare them as
// text, without a word. Text (`${a}`, String(a)) stays possible, and so does
// what the library itself does with +x.
const proto = D.prototype as unknown as Record<string, unknown>
const plainText = Reflect.get(proto, 'valueOf') as (this: D) => string
const add = proto.plus as (this: D, other: D) => D
let inside = 0
for (const name of Object.keys(proto)) {
  const method = proto[name]
  if (typeof method !== 'function' || name === 'constructor') continue
  const takesNumber = OTHER_NUMBER.has(name)
  const settles = SETTLED.has(name)
  proto[name] = function (this: D, ...args: unknown[]) {
    if (takesNumber) {
      const other = decimal(args[0], `Decimal.${name}`)
      args[0] = settles ? settle(other) : other
    }
    inside++
    try {
      return (method as (...list: unknown[]) => unknown).apply(
        settles ? settle(this) : this,
        args,
      ) as unknown
    } finally {
      inside--
    }
  }
}
proto.valueOf = function (this: D) {
  if (inside) return plainText.call(this) as string
  throw new TypeError(
    L({
      ko: 'Decimal 값에는 + - * / < > ==를 쓸 수 없습니다. a.plus(b), a.minus(b), a.times(b), a.div(b), a.lt(b), a.gt(b), a.eq(b), sum(목록)을 쓰세요. 정렬할 때는 a.cmp(b), 보통 수로 바꿀 때는 a.toNumber()입니다.',
      en: '+ - * / < > == do not work on Decimal values. Use a.plus(b), a.minus(b), a.times(b), a.div(b), a.lt(b), a.gt(b), a.eq(b) and sum(list); a.cmp(b) to sort, a.toNumber() for a plain number.',
    }),
  )
}

const Decimal = new Proxy(D, {
  construct: (_target, [value]: unknown[]) => decimal(value, 'Decimal'),
  apply: (_target, _self, [value]: unknown[]) => decimal(value, 'Decimal'),
  get: (target, key) =>
    key === 'sum' ? sum : (Reflect.get(target, key) as unknown),
})
/** Number(a) is a wish to turn a decimal value into a plain one, unlike a - b. */
const PlainNumber = new Proxy(Number, {
  apply: (target, _self, args: unknown[]) =>
    args.length ? target(plain(args[0])) : 0,
})
const plain = (value: unknown) =>
  value instanceof D ? value.toNumber() : value

/**
 * The smallest amount that is kept: 1 or 5 and a power of ten, not a count of
 * decimals. 0 can only mean a whole number; whoever writes 0 and 1 side by side
 * counts decimals.
 */
function unitOf(unit: unknown, from: string): D {
  const value = unit === undefined ? new D(NaN) : exact(unit, from)
  const digits = value.toFixed().replace(/^0*\.?0*/, '')
  if (value.isZero() || (value.gt(0) && /^[15]0*$/.test(digits)))
    seen.units.add(value.toString())
  else digitsError(shown(unit), from)
  if (seen.units.has('0') && seen.units.has('1')) digitsError('0, 1', from)
  return value.isZero() ? new D(1) : value
}
function digitsError(got: string, from: string): never {
  throw new RangeError(
    L({
      ko: `${from}(값, 단위): 단위는 소수 자릿수가 아니라 남길 가장 작은 값입니다. 원 미만을 버리거나 반올림하면 1, 10원 미만이면 10, 소수 첫째 자리까지면 0.1, 센트까지면 0.01입니다. 받은 단위: ${got}`,
      en: `${from}(x, unit): unit is the smallest amount that is kept, not a number of decimals: 1 for a whole won, 10 for tens, 0.1 for one decimal, 0.01 for cents. Got ${got}`,
    }),
  )
}
const nearest =
  (name: string, mode: DecimalJs.Rounding) =>
  (value: unknown, unit: unknown): D =>
    decimal(value, name).toNearest(unitOf(unit, name), mode)

/** The functions of calculate, which are tried here as well: n decimals, -1 for tens. */
const toDecimals =
  (name: string, mode: DecimalJs.Rounding) =>
  (value: unknown, digits: unknown = 0): D => {
    const n = exact(digits, name).toNumber()
    if (!isNumber(n) || own.abs(n) > 20)
      throw new RangeError(
        L({
          ko: `${name}(값, 자릿수): 자릿수는 남길 소수 자릿수입니다. 0은 정수까지, 2는 소수 둘째 자리까지, -1은 십의 자리까지입니다. 받은 자릿수: ${shown(digits)}`,
          en: `${name}(x, n): n is the number of decimals that are kept: 0 for a whole number, 2 for cents, -1 for tens. Got ${shown(digits)}`,
        }),
      )
    return decimal(value, name).toNearest(new D(10).pow(-n), mode)
  }
// The library rounds to a whole number and says nothing about what else it was
// given: x.round(2) made 5 of 5.25. That one is a number of decimals. Models write
// x.floor(1) for whole units, which stays so. Any other number may be either.
const UNITS = new Set<unknown>([1, 5])
for (const name of ['round', 'floor', 'ceil', 'trunc', 'truncated']) {
  const whole = Reflect.get(proto, name) as (this: D) => D
  const rounds = name === 'round'
  proto[name] = function (
    this: D,
    given: unknown = 0,
    mode?: DecimalJs.Rounding,
  ) {
    const n = plain(given)
    if (mode === undefined && (n === 0 || (n === 1 && !rounds)))
      return whole.call(this) as D
    if (rounds && isNumber(n) && !UNITS.has(n) && own.abs(n as number) < 10)
      return toDecimals(
        name,
        mode === undefined ? DecimalJs.ROUND_HALF_UP : mode,
      )(this, n)
    const call = `${name}(${[given, mode]
      .slice(0, mode === undefined ? 1 : 2)
      .map(shown)
      .join(', ')})`
    throw new RangeError(
      L({
        ko: `Decimal의 ${call} 호출은 받지 않습니다. 자릿수 대신 단위를 적으세요: 10원 미만을 버리면 cutBelow(값, 10), 올리면 cutUp(값, 10), 소수 첫째 자리까지 반올림하면 roundTo(값, 0.1)`,
        en: `${call} of a Decimal is not taken. Name the unit, not a number of decimals: cutBelow(x, 10) drops what is below 10, cutUp(x, 10) raises to it, roundTo(x, 0.1) rounds to one decimal`,
      }),
    )
  }
}
const pct_change = (from: unknown, to: unknown): D => {
  const [a, b] = [decimal(from, 'pct_change'), decimal(to, 'pct_change')]
  return b.minus(a).times(100).div(a.abs())
}

/** The numbers of a list or of the arguments; empty cells are left out and counted. */
function numbers(list: unknown[], from: string): D[] {
  const values =
    list.length === 1 && typeof list[0] === 'object' && !(list[0] instanceof D)
      ? Array.from((list[0] ?? []) as Iterable<unknown>)
      : list
  const found: D[] = []
  for (let i = 0; i < values.length; i++) {
    const value = values[i]
    if (value === null || value === '') seen.skipped++
    else found.push(decimal(value, `${from}[${i}]`))
  }
  return found
}
/** Rounded once, at the end: large amounts may cancel each other out. */
function total(values: D[]): D {
  inside++
  D.set({ precision: 1000 })
  try {
    let sum = new D(0)
    for (const value of values) sum = add.call(sum, value) as D
    return sum.toSignificantDigits(DIGITS)
  } finally {
    D.set({ precision: DIGITS })
    inside--
  }
}
const sum = (...list: unknown[]): D => total(numbers(list, 'sum'))

function filled(values: D[], from: string): D[] {
  if (values.length) return values
  throw new RangeError(
    `${from}: ${L({ ko: '수가 하나도 없습니다.', en: 'there is no number in the list.' })}`,
  )
}
const average = (values: D[]): D => total(values).div(values.length)
const avg = (...list: unknown[]): D =>
  average(filled(numbers(list, 'avg'), 'avg'))
/** A statistic as a plain number, with the digits that such a number holds. */
const figure = (value: D): number =>
  Number(value.toSignificantDigits(15).toString())
const squares = (values: D[], mean: D): D =>
  total(values.map((value) => value.minus(mean).pow(2)))
const deviation = (list: unknown[], less: number, from: string): number => {
  const values = numbers(list, from)
  if (values.length <= less)
    throw new RangeError(
      `${from}: ${L({ ko: '수가 모자랍니다.', en: 'there are not enough numbers.' })}`,
    )
  return figure(
    squares(values, average(values))
      .div(values.length - less)
      .sqrt(),
  )
}
/** Pairs in which both sides hold a number. */
function pairs(xs: unknown, ys: unknown, from: string): [D[], D[]] {
  const a = Array.from(xs as Iterable<unknown>)
  const b = Array.from(ys as Iterable<unknown>)
  if (a.length !== b.length)
    throw new RangeError(
      `${from}: ${L({ ko: `두 목록의 길이가 다릅니다(${a.length}, ${b.length}).`, en: `the two lists differ in length (${a.length}, ${b.length}).` })}`,
    )
  const both = a.flatMap((x, i) => {
    if (x !== null && b[i] !== null) return [i]
    seen.skipped++
    return []
  })
  if (both.length < 2)
    throw new RangeError(
      `${from}: ${L({ ko: '두 쌍 이상이 있어야 합니다.', en: 'needs two pairs or more.' })}`,
    )
  return [
    both.map((i) => decimal(a[i], `${from} x[${i}]`)),
    both.map((i) => decimal(b[i], `${from} y[${i}]`)),
  ]
}
function line(xs: unknown, ys: unknown) {
  const [x, y] = pairs(xs, ys, 'stats.line')
  const [mx, my] = [average(x), average(y)]
  const [sx, sy] = [squares(x, mx), squares(y, my)]
  if (sx.isZero())
    throw new RangeError(
      `stats.line: ${L({ ko: 'x가 모두 같습니다.', en: 'all x are the same.' })}`,
    )
  const xy = total(x.map((value, i) => value.minus(mx).times(y[i].minus(my))))
  const slope = xy.div(sx)
  return {
    slope: figure(slope),
    intercept: figure(my.minus(slope.times(mx))),
    r2: sy.isZero() ? 1 : figure(xy.pow(2).div(sx.times(sy))),
    n: x.length,
  }
}
function corr(xs: unknown, ys: unknown): number {
  const [x, y] = pairs(xs, ys, 'stats.corr')
  const [mx, my] = [average(x), average(y)]
  const below = squares(x, mx).times(squares(y, my))
  if (below.isZero())
    throw new RangeError(
      `stats.corr: ${L({ ko: '한쪽 값이 모두 같습니다.', en: 'all values of one list are the same.' })}`,
    )
  return figure(
    total(x.map((value, i) => value.minus(mx).times(y[i].minus(my)))).div(
      below.sqrt(),
    ),
  )
}
const stats = {
  sum: (...list: unknown[]) => figure(total(numbers(list, 'stats.sum'))),
  mean: (...list: unknown[]) =>
    figure(average(filled(numbers(list, 'stats.mean'), 'stats.mean'))),
  median: (...list: unknown[]) => {
    const values = filled(numbers(list, 'stats.median'), 'stats.median')
    sort.call(values, (a: D, b: D) => a.cmp(b))
    const middle = values.length >> 1
    return figure(
      values.length % 2
        ? values[middle]
        : average(values.slice(middle - 1, middle + 1)),
    )
  },
  stdev: (...list: unknown[]) => deviation(list, 1, 'stats.stdev'),
  stdevp: (...list: unknown[]) => deviation(list, 0, 'stats.stdevp'),
  corr,
  line,
}

/**
 * A column that a table does not have reads as undefined without a word, and a
 * filter on it finds nothing. Own columns never get here, so it costs nothing.
 */
const missed = new Set<unknown>(['then', 'toJSON'])
const noColumn = new Proxy(Object.prototype, {
  get(target, key) {
    if (typeof key === 'string' && !(key in target) && !missed.has(key)) {
      missed.add(key)
      host.miss(key)
    }
    return Reflect.get(target, key) as unknown
  },
})

function readText(path: unknown): string {
  return host.read(String(path))
}
function listFiles(folder: unknown = ''): string[] {
  return JSON.parse(host.list(String(folder))) as string[]
}
/**
 * scriptCode.ts puts this around what a script compares with a number in quotes:
 * the cell 1 equals "1", as the script means it, and "01" and null do not.
 */
function __asText(value: unknown, number: number, text: string): unknown {
  if (!seen.tables || value !== number) return value
  seen.matched.add(text)
  return text
}
function parseCsv(input: unknown): Row[] {
  const text = String(input)
  // A path in place of its text.
  const { headers, rows } = JSON.parse(
    host.table(TABLE_PATH.test(text) ? host.read(text) : text),
  ) as { headers: string[]; rows: unknown[][] }
  seen.tables = true
  return rows.map((cells) => {
    const row = Object.create(noColumn) as Row
    for (let i = 0; i < headers.length; i++) row[headers[i]] = cells[i]
    return row
  })
}
function num(value: unknown): number {
  if (typeof value === 'number') return value
  const digits = exact(value, 'num')
  const short = digits.toNumber()
  if (new D(short).eq(digits)) return short
  throw new RangeError(
    `num: ${shown(value)} ${L({ ko: '값은 자릿수가 많아 보통 수에 다 담기지 않습니다. new Decimal(글자)를 쓰세요.', en: 'has more digits than a plain number holds. Use new Decimal(text).' })}`,
  )
}

type Key = string | ((row: Row) => unknown)
function keyOf(
  rows: Row[],
  key: Key,
  side: string,
): (row: Row) => string | null {
  // Every row inherits a "constructor", which is no column.
  const has = (row: Row, name: string) => Object.hasOwn(row, name)
  if (
    typeof key === 'string' &&
    rows.length &&
    !rows.some((row) => has(row, key))
  )
    throw new RangeError(
      L({
        ko: `join: ${side} 행에 '${key}' 열이 없습니다. 있는 열: ${Object.keys(rows[0]).slice(0, 30).join(', ')}`,
        en: `join: the ${side} rows have no column '${key}'. Columns: ${Object.keys(rows[0]).slice(0, 30).join(', ')}`,
      }),
    )
  return (row) => {
    const value =
      typeof key !== 'string' ? key(row) : has(row, key) ? row[key] : null
    const text =
      value === null || value === undefined ? '' : textOf(value).trim()
    return text === '' ? null : text
  }
}
const keyFact = (keys: string[]): KeyFact => ({
  count: keys.length,
  samples: keys.slice(0, 3).map((key) => key.slice(0, 40)),
})
/** Rows of both sides with the same key, as pairs; tells which keys met. */
function join(
  left: Row[],
  right: Row[],
  leftKey: Key,
  rightKey: Key = leftKey,
) {
  const of = [
    keyOf(left, leftKey, L({ ko: '왼쪽', en: 'left' })),
    keyOf(right, rightKey, L({ ko: '오른쪽', en: 'right' })),
  ]
  let withoutKey = 0
  const [a, b] = [left, right].map((rows, side) => {
    const groups = new Map<string, Row[]>()
    for (const row of rows) {
      const key = of[side](row)
      if (key === null) withoutKey++
      else if (groups.has(key)) groups.get(key)?.push(row)
      else groups.set(key, [row])
    }
    return groups
  })
  const only = (one: Map<string, Row[]>, other: Map<string, Row[]>) =>
    keyFact([...one.keys()].filter((key) => !other.has(key)))
  const repeated = (one: Map<string, Row[]>) =>
    keyFact([...one].filter(([, rows]) => rows.length > 1).map(([key]) => key))
  if (seen.joins.length < 5)
    seen.joins.push({
      both: [...a.keys()].filter((key) => b.has(key)).length,
      leftOnly: only(a, b),
      rightOnly: only(b, a),
      leftRepeated: repeated(a),
      rightRepeated: repeated(b),
      withoutKey,
    })
  return left.flatMap((row) => {
    const key = of[0](row)
    return key === null ? [] : (b.get(key) ?? []).map((other) => [row, other])
  })
}

/** Writes a value the way the model reads it; decimal values keep every digit. */
function writer(limit: number) {
  const invalid: string[] = []
  const noise: string[] = []
  const above: unknown[] = []
  let size = 0
  let stopped = false
  const out: string[] = []
  const put = (text: string) => {
    if (stopped) return
    size += text.length
    out.push(text)
    if (size > limit) stopped = true
  }
  const note = (list: string[], path: string) => {
    if (list.length < 5)
      list.push(path.slice(0, 200) || L({ ko: '결과', en: 'result' }))
  }
  function entries(
    items: Iterable<[string, unknown]>,
    path: string,
    depth: number,
  ) {
    put('{')
    let first = true
    for (const [key, value] of items) {
      if (stopped) return
      if (typeof value === 'function' || value === undefined) continue
      put(`${first ? '' : ','}${toJson(key)}:`)
      first = false
      write(value, path ? `${path}.${key}` : key, depth + 1)
    }
    put('}')
  }
  function write(value: unknown, path: string, depth: number): void {
    if (stopped) return
    if (value instanceof D) {
      if (!value.isFinite()) note(invalid, path)
      // An endless quotient: twenty digits tell as much as forty.
      const cut = value.precision() > KEPT
      return put((cut ? value.toSignificantDigits(20) : value).toString())
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) note(invalid, path)
      else if (!isNumber(value)) {
        seen.fraction = true
        if (noisy(value)) {
          note(noise, path)
          return put(String(Number(toPrecision.call(value, 15))))
        }
      }
      return put(String(value))
    }
    if (typeof value === 'string') return put(depth ? toJson(value) : value)
    if (typeof value !== 'object') return put(textOf(value))
    if (value === null) return put('null')
    if (value instanceof Date) return put(toJson(dateText(value)))
    if (above.includes(value) || depth > 40)
      throw new TypeError(
        L({
          ko: '돌려준 값이 자기 자신을 담고 있거나 너무 깊습니다.',
          en: 'the returned value contains itself or is nested too deeply.',
        }),
      )
    above.push(value)
    if (value instanceof Map)
      entries(
        [...value].map(([key, item]): [string, unknown] => [String(key), item]),
        path,
        depth,
      )
    else if (Symbol.iterator in value) {
      put('[')
      let index = 0
      for (const item of value as Iterable<unknown>) {
        if (stopped) break
        if (index) put(',')
        write(item ?? null, `${path}[${index}]`, depth + 1)
        index++
      }
      put(']')
    } else entries(Object.entries(value), path, depth)
    above.pop()
  }
  return { write, out, invalid, noise, stopped: () => stopped }
}

/** 2026-11-03 for a day, whichever way the script made it. */
function dateText(value: Date): string {
  if (Number.isNaN(value.getTime())) return 'Invalid Date'
  const iso = value.toISOString()
  if (iso.endsWith('T00:00:00.000Z')) return iso.slice(0, 10)
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())}`
  const time = `${two(value.getHours())}:${two(value.getMinutes())}:${two(value.getSeconds())}`
  return time === '00:00:00' ? day : `${day} ${time}`
}

function log(...values: unknown[]): void {
  host.log(
    values
      .map((value) => {
        const text = writer(1000)
        try {
          text.write(value, '', 0)
        } catch {
          return shown(value)
        }
        return text.out.join('')
      })
      .join(' '),
  )
}

// Rounding a binary fraction is not changed, only counted: Math.floor of
// 1998.9999999999998 stays 1998, and the result says that it happened. A
// decimal value is rounded as it is.
const countRounding = (name: string, value: unknown) => {
  if (
    inside ||
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    isNumber(value * 2)
  )
    return
  seen.rounded.set(name, (seen.rounded.get(name) ?? 0) + 1)
}
const exactly = {
  round: DecimalJs.ROUND_HALF_CEIL,
  floor: DecimalJs.ROUND_FLOOR,
  ceil: DecimalJs.ROUND_CEIL,
  trunc: DecimalJs.ROUND_DOWN,
}
for (const name of ['round', 'floor', 'ceil', 'trunc'] as const)
  Math[name] = (value: unknown) => {
    if (value instanceof D)
      return value.toDecimalPlaces(0, exactly[name]).toNumber()
    countRounding(`Math.${name}`, value)
    return own[name](value as number)
  }
Math.abs = (value: unknown) => own.abs(plain(value) as number)
for (const name of ['max', 'min'] as const)
  Math[name] = (...values: unknown[]) =>
    own[name](...(values.map(plain) as number[]))
Number.prototype.toFixed = function (digits?: number) {
  countRounding('toFixed', Number(this))
  return toFixed.call(this, digits) as string
}

// sort() compares text: 10 comes before 9, and a Decimal is compared digit by
// digit. A comparison may give a Decimal: (a, b) => a.minus(b).
function comparing(list: readonly unknown[], compare?: Compare) {
  if (typeof compare === 'function')
    return (a: unknown, b: unknown) => {
      const order = compare(a, b)
      return order instanceof D ? order.cmp(0) : order
    }
  const hasDecimal = list.some((item) => item instanceof D)
  const byText = sort.call(
    list.filter((item) => typeof item === 'number'),
  ) as number[]
  if (!hasDecimal && byText.every((item, i) => !i || byText[i - 1] <= item))
    return compare
  throw new TypeError(
    hasDecimal
      ? L({
          ko: 'sort()는 글자 순서로 늘어놓습니다. Decimal 값은 sort((a, b) => a.cmp(b))로 늘어놓으세요.',
          en: 'sort() compares text. Sort Decimal values with sort((a, b) => a.cmp(b)).',
        })
      : L({
          ko: 'sort()는 글자 순서로 늘어놓아 10이 9보다 앞에 옵니다. 수는 sort((a, b) => a - b)로 늘어놓으세요.',
          en: 'sort() compares text, so 10 comes before 9. Sort numbers with sort((a, b) => a - b).',
        }),
  )
}
Object.assign(Array.prototype, {
  sort(this: unknown[], compare?: Compare) {
    return sort.call(this, comparing(this, compare)) as unknown[]
  },
  toSorted(this: unknown[], compare?: Compare) {
    return toSorted.call(this, comparing(this, compare)) as unknown[]
  },
})
for (const name of ['sort', 'toSorted'])
  Object.defineProperty(Array.prototype, name, { enumerable: false })

Object.assign(shared, {
  readText,
  listFiles,
  parseCsv,
  __asText,
  num,
  join,
  Decimal,
  Number: PlainNumber,
  cutBelow: nearest('cutBelow', DecimalJs.ROUND_DOWN),
  cutUp: nearest('cutUp', DecimalJs.ROUND_UP),
  roundTo: nearest('roundTo', DecimalJs.ROUND_HALF_UP),
  round: toDecimals('round', DecimalJs.ROUND_HALF_UP),
  trunc: toDecimals('trunc', DecimalJs.ROUND_DOWN),
  floor: toDecimals('floor', DecimalJs.ROUND_FLOOR),
  ceil: toDecimals('ceil', DecimalJs.ROUND_CEIL),
  pct_change,
  sum,
  avg,
  stats,
  log,
  console: { log, info: log, warn: log, error: log, debug: log, table: log },
})
shared.__finish = (value) => {
  const text = writer(200_000)
  text.write(value, '', 0)
  const written = text.out.join('')
  const finished: Finished = {
    value: written,
    stopped: text.stopped(),
    invalid: text.invalid,
    empty:
      value === undefined
        ? 'undefined'
        : ['', '[]', '{}', 'null'].includes(written)
          ? 'empty'
          : 'none',
    arithmetic: {
      decimal: seen.decimal,
      fraction: seen.fraction,
      noisy: text.noise,
      converted: seen.converted,
      rounded: [...seen.rounded].map(([name, count]) => ({ name, count })),
    },
    joins: seen.joins,
    matched: [...seen.matched].slice(0, 5),
    skipped: seen.skipped,
    zeroUnit: seen.units.has('0'),
  }
  return toJson(finished)
}
