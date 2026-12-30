import { validTaskDate } from '../vault-facts/taskDueDate'

export type NoteDateSource = 'frontmatter' | 'filename' | 'none'

export type MatchedNoteDate = {
  path: string
  date: string
  source: NoteDateSource
}

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})(?:$|[^0-9])/

function localDateString(date: Date): string {
  if (Number.isNaN(date.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

/** Frontmatter `date` as plain text (YAML scalars, lists and local dates). */
export function frontmatterDateText(value: unknown): string {
  if (Array.isArray(value)) return value.map(frontmatterDateText).join(',')
  if (typeof value === 'string') return value
  if (value instanceof Date) return localDateString(value)
  return typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : ''
}

function leadingRealDate(text: string): string | undefined {
  const match = DATE_PREFIX.exec(text.trim())
  return match && validTaskDate(match[1]) ? match[1] : undefined
}

/** Frontmatter calendar date, else YYYY-MM-DD at the start of the filename, else none. */
export function resolveNoteDate(
  fmDateText: string,
  path: string,
): MatchedNoteDate {
  const fmDate = leadingRealDate(fmDateText)
  if (fmDate) return { path, date: fmDate, source: 'frontmatter' }
  const fileName = path.split('/').pop() ?? path
  const nameDate = leadingRealDate(fileName)
  if (nameDate) return { path, date: nameDate, source: 'filename' }
  return { path, date: '', source: 'none' }
}
