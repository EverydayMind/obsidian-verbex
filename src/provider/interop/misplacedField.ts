import type { JsonObject } from './protocol'

const MAX_PLACES = 3

/** A place of the same name that takes another kind of value is no advice. */
function takes(node: JsonObject, value: unknown): boolean {
  const kind =
    value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  const same =
    node.type === undefined ||
    node.type === kind ||
    (node.type === 'integer' && Number.isInteger(value))
  const outside =
    typeof value === 'number' &&
    (value < Number(node.minimum ?? -Infinity) ||
      value > Number(node.maximum ?? Infinity))
  return (
    same &&
    !outside &&
    (!Array.isArray(node.enum) || (node.enum as unknown[]).includes(value))
  )
}

/**
 * Where a tool does take a field of this name and value, so a misplaced
 * argument is moved instead of dropped or sent again. None when the name is common.
 */
export function placesFor(
  schema: JsonObject,
  name: string,
  value: unknown,
): string[] {
  const places: string[] = []
  const walk = (node: JsonObject, at: string): void => {
    for (const [key, child] of Object.entries(
      (node.properties ?? {}) as Record<string, JsonObject>,
    )) {
      if (key === name && takes(child, value)) places.push(at + key)
      walk(child, `${at}${key}.`)
    }
    const items = node.items
    if (items && typeof items === 'object' && !Array.isArray(items))
      walk(items, at.replace(/\.$/, '[].'))
  }
  walk(schema, '')
  return places.length > MAX_PLACES ? [] : places
}

export function goesIn(places: string[]): string {
  if (!places.length) return ''
  return places.length === 1
    ? ` (this field goes in ${places[0]})`
    : ` (a field of this name goes in ${places.join(' or ')})`
}
