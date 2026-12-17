import { type Note, values } from './noteQueryValues'

export function numberOf(text: string): number | undefined {
  const s = text.trim()
  if (
    !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s) &&
    !/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)
  )
    return undefined
  const n = Number(s.replaceAll(',', ''))
  return Number.isFinite(n) ? n : undefined
}
type Key =
  | { kind: 'number'; value: number }
  | { kind: 'text'; text: string }
  | undefined
export function sortKey(note: Note, field: string): Key {
  const text = values(note, field)[0]?.text
  if (text === undefined) return undefined
  const value = numberOf(text)
  return value === undefined
    ? { kind: 'text', text }
    : { kind: 'number', value }
}
export function compareKeys(a: Key, b: Key, desc = false): number {
  if (!a || !b) return a === b ? 0 : !a ? 1 : -1
  if (a.kind !== b.kind) return a.kind === 'number' ? -1 : 1
  const cmp =
    a.kind === 'number' && b.kind === 'number'
      ? a.value - b.value
      : a.kind === 'text' && b.kind === 'text'
        ? a.text.localeCompare(b.text, 'ko')
        : 0
  return desc ? -cmp : cmp
}
