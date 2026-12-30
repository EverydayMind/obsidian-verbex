/**
 * What the app and the script worker say to each other. The app reads every
 * file before the script starts and hands over text; while a script runs there
 * is no way back into the app.
 */
import { PLUGIN_TABLE_EXTENSIONS } from '../tables/pluginTable'

export const SCRIPT_LIMITS = {
  /** Files that one call hands over with their text. */
  files: 20,
  bytes: 8 * 1024 * 1024,
  /** Columns times rows of one table, short rows filled up. */
  cells: 5_000_000,
  /** Paths that listFiles gives for one folder. */
  listed: 1000,
  /** Reading, engine and answer together. */
  milliseconds: 5000,
  /** All tables that plugins read for one call, before the script starts. */
  tableMilliseconds: 25_000,
  memory: 128 * 1024 * 1024,
  code: 8000,
  result: 6000,
  logLines: 50,
  logLine: 400,
} as const

export const SCRIPT_EXTENSIONS = ['csv', 'tsv', 'txt', 'md', 'json'] as const

const TABLE_FILES = PLUGIN_TABLE_EXTENSIONS.join('|')

/**
 * Text that names a table and is not one: a .csv or .tsv file, or a workbook or
 * document, with `#…` behind it when one of its tables is picked.
 */
export const TABLE_PATH = new RegExp(
  `^[^\\n\\r]+\\.(?:csv|tsv|${TABLE_FILES})(?:#[^\\n\\r]*)?$`,
  'i',
)
const PICK = new RegExp(`(\\.(?:${TABLE_FILES}))#.*$`, 'i')
/** The path of the file, without the table that was picked. */
export const fileOfTable = (path: string): string => path.replace(PICK, '$1')

/** What a script finds beside JavaScript itself. */
export const SCRIPT_NAMES = [
  'readText',
  'listFiles',
  'parseCsv',
  'num',
  'join',
  'Decimal',
  'cutBelow',
  'cutUp',
  'roundTo',
  'round',
  'trunc',
  'floor',
  'ceil',
  'pct_change',
  'sum',
  'avg',
  'stats',
  'log',
] as const

export type ScriptLocale = 'ko' | 'en'

/** `names`: how the call wrote the path, next to the path itself. */
export type ScriptFile = {
  path: string
  names: string[]
  text: string
  /** Why the file has no text. A script that reads it stops with this. */
  problem?: string
}
export type ScriptFolder = { path: string; names: string[]; files: string[] }

export type ScriptRequest = {
  code: string
  locale: ScriptLocale
  files: ScriptFile[]
  folders: ScriptFolder[]
  milliseconds: number
}

/** The one message to a worker. */
export type ScriptJob = { request: ScriptRequest; wasm: ArrayBuffer }

export type ColumnFact = {
  name: string
  numbers: number
  blanks: number
  texts: number
  /** The first cell that is no number, when most of the others are. */
  sample?: string
  /** Exact sum of the numbers. */
  sum?: string
}

export type TableFact = {
  path?: string
  rows: number
  headers: string[]
  /** Only the columns that the code names. */
  columns: ColumnFact[]
  /** Rows that look like totals: number of the data row, and its label. */
  totals: { row: number; label: string }[]
  /** Headers that were empty or repeated, under the name they got. */
  renamed: string[]
  /** Data rows with more or fewer cells than the header. */
  uneven: { rows: number; first: number }
  /** Rows of nothing but empty cells, which are left out. */
  emptyRows: number
  /** A column that the script may have used holds a number with decimals. */
  fractions: boolean
}

export type KeyFact = { count: number; samples: string[] }
export type JoinFact = {
  both: number
  leftOnly: KeyFact
  rightOnly: KeyFact
  leftRepeated: KeyFact
  rightRepeated: KeyFact
  withoutKey: number
}

export type Arithmetic = {
  state: 'none' | 'decimal' | 'mixed' | 'binary'
  /** Fields of the result that carry the noise of a binary fraction. */
  noisy: string[]
  /** Binary fractions with such noise that were made into Decimal values. */
  converted: number
  /** Functions that rounded a binary fraction, with the number of calls. */
  rounded: { name: string; count: number }[]
}

export type ScriptError = {
  kind:
    | 'syntax'
    | 'runtime'
    | 'time'
    | 'memory'
    | 'stack'
    | 'pending'
    | 'unwritable'
    | 'engine'
  name: string
  message: string
  line?: number
  source?: string
  /** A given function that the line calls although a variable took its name. */
  hides?: string
}

export type ScriptReply = {
  value: string
  /** Characters of the value before it was cut; more than this when `stopped`. */
  length: number
  stopped: boolean
  error?: ScriptError
  log: string[]
  logDropped: number
  /** Files whose text the script asked for, as the worker recorded them. */
  read: string[]
  /** Files that the script tried to read and could not, with what it was told. */
  unread: { path: string; reason: string }[]
  /** Folders whose names the script asked for. */
  listed: string[]
  tables: TableFact[]
  /** Columns that the script asked of a row that does not have them. */
  missing: string[]
  joins: JoinFact[]
  /** Numbers in quotes that counted as equal to the same number. */
  matched: string[]
  /** Empty cells that sum and stats left out. */
  skipped: number
  /** A rounding unit of 0 was read as 1. */
  zeroUnit: boolean
  arithmetic: Arithmetic
  /** Fields that are NaN or infinite, and a result that is empty or missing. */
  invalid: string[]
  empty: 'none' | 'undefined' | 'empty'
}

export function emptyReply(): ScriptReply {
  return {
    value: '',
    length: 0,
    stopped: false,
    log: [],
    logDropped: 0,
    read: [],
    unread: [],
    listed: [],
    tables: [],
    missing: [],
    joins: [],
    matched: [],
    skipped: 0,
    zeroUnit: false,
    arithmetic: { state: 'none', noisy: [], converted: 0, rounded: [] },
    invalid: [],
    empty: 'none',
  }
}
