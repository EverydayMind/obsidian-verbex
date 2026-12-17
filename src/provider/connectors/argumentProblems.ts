import { suggestion } from '../../core/tools/argumentSuggestion'

import type { ArgumentSchema } from './manifestSchema'

export function connectorArgumentProblems(
  schema: ArgumentSchema | undefined,
  value: unknown,
  limit = 20,
): string[] {
  const result: string[] = []
  const add = (text: string) => {
    if (result.length < limit) result.push(text)
  }
  function visit(
    node: ArgumentSchema | undefined,
    input: unknown,
    path: string,
  ): void {
    if (result.length >= limit) return
    if (!node) {
      add(`${path}: missing schema`)
      return
    }
    if (node.enum && !node.enum.includes(input as string | number | boolean))
      add(`${path}: not an allowed value`)
    const actual =
      input === null ? 'null' : Array.isArray(input) ? 'array' : typeof input
    if (
      actual !== node.type &&
      !(node.type === 'integer' && actual === 'number')
    ) {
      add(`${path}: expected ${node.type}, received ${actual}`)
      return
    }
    if (typeof input === 'string') {
      if (input.length > (node.maxLength ?? 0))
        add(`${path}: too long (max ${node.maxLength ?? 0})`)
      if (input.length < (node.minLength ?? 0))
        add(`${path}: too short (min ${node.minLength ?? 0})`)
    }
    if (typeof input === 'number') {
      if (!Number.isFinite(input)) add(`${path}: not a finite number`)
      if (node.type === 'integer' && !Number.isInteger(input))
        add(`${path}: expected integer`)
      if (input < (node.minimum ?? -Infinity))
        add(`${path}: below minimum ${node.minimum ?? -Infinity}`)
      if (input > (node.maximum ?? Infinity))
        add(`${path}: above maximum ${node.maximum ?? Infinity}`)
    }
    if (Array.isArray(input)) {
      if (input.length > (node.maxItems ?? 0))
        add(`${path}: too many items (max ${node.maxItems ?? 0})`)
      input.forEach((item, index) =>
        visit(node.items, item, `${path}[${index}]`),
      )
    }
    if (
      node.type === 'object' &&
      input &&
      typeof input === 'object' &&
      !Array.isArray(input)
    ) {
      const record = input as Record<string, unknown>
      const props = node.properties ?? {}
      let listed = false
      for (const key of Object.keys(record)) {
        if (!Object.prototype.hasOwnProperty.call(props, key)) {
          const near = suggestion(key, Object.keys(props))
          add(
            `${path}: unknown field ${key.slice(0, 64)}${listed ? '' : ` (allowed: ${Object.keys(props).join(', ')})`}${near ? ` (suggestion: ${near})` : ''}`,
          )
          listed = true
        } else visit(props[key], record[key], `${path}.${key}`)
      }
      for (const key of node.required ?? [])
        if (!Object.prototype.hasOwnProperty.call(record, key))
          add(`${path}: missing field ${key}`)
    }
  }
  visit(schema, value, '$')
  return result
}
