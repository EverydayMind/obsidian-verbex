import { fmValue } from '../tools/propertyMatch'

/**
 * A property of the note. YAML reads `owner: [[Name]]` without quotes as a list
 * in a list; it is the link its writer meant.
 */
export function noteProperty(
  note: { frontmatter: Record<string, unknown> },
  field: string,
): unknown {
  const raw: unknown = fmValue(note.frontmatter, field)
  const inner: unknown = Array.isArray(raw) && raw.length === 1 ? raw[0] : null
  const name: unknown =
    Array.isArray(inner) && inner.length === 1 ? inner[0] : null
  return typeof name === 'string' || typeof name === 'number'
    ? `[[${name}]]`
    : raw
}
