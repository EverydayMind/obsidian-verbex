import { fmValue } from '../tools/propertyMatch'

import { frontmatter } from './noteQueryFacts'
import * as modelText from './noteQueryToolsText'
import { type Note, values } from './noteQueryValues'

const isLink = (value: unknown) =>
  typeof value === 'string' && /^\s*\[\[[^\]]+\]\]\s*$/.test(value)

export function rowValue(note: Note, field: string, max = 120): string {
  const raw = frontmatter(field) ? fmValue(note.frontmatter, field) : undefined
  if (Array.isArray(raw) && (raw.length > 1 || raw.some(isLink))) {
    const text = JSON.stringify(raw)
    return text.length > max ? `${text.slice(0, max - 2)}…]` : text
  }
  // A link keeps its brackets: a condition or a new property is written with them.
  const text = isLink(raw)
    ? String(raw).trim()
    : (values(note, field)[0]?.text ?? modelText.noValue())
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
