import { suggestion } from '../../core/tools/argumentSuggestion'
import { L } from '../../i18n/modelText'

import { goesIn, placesFor } from './misplacedField'
import type { JsonObject, JsonValue } from './protocol'

const TYPES = new Set([
  'object',
  'array',
  'string',
  'integer',
  'number',
  'boolean',
  'null',
])
const KEYWORDS = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'description',
])
export const MAX_SCHEMA_DEPTH = 8

const isRecord = (value: unknown): value is JsonObject =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const has = (object: object, key: string): boolean =>
  Object.getOwnPropertyDescriptor(object, key) !== undefined
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/**
 * The supported JSON Schema subset: single `type`, closed objects, no $ref,
 * pattern, format or combinators. Returns the first problem, or undefined.
 */
export function schemaProblem(
  schema: JsonValue,
  path = '$',
  depth = 0,
): string | undefined {
  if (depth > MAX_SCHEMA_DEPTH) return `${path}: schema too deep`
  if (!isRecord(schema)) return `${path}: schema must be an object`
  for (const key of Object.keys(schema))
    if (!KEYWORDS.has(key)) return `${path}: unsupported keyword ${key}`
  if (typeof schema.type !== 'string' || !TYPES.has(schema.type))
    return `${path}: type must be one supported type`
  if (
    schema.description !== undefined &&
    typeof schema.description !== 'string'
  )
    return `${path}: description must be a string`
  for (const key of ['minimum', 'maximum'] as const)
    if (schema[key] !== undefined && typeof schema[key] !== 'number')
      return `${path}: ${key} must be a number`
  for (const key of ['minLength', 'maxLength', 'minItems', 'maxItems'] as const)
    if (schema[key] !== undefined && !isCount(schema[key]))
      return `${path}: ${key} must be a non-negative integer`
  if (schema.enum !== undefined && !Array.isArray(schema.enum))
    return `${path}: enum must be an array`
  if (schema.type === 'object') {
    if (schema.additionalProperties !== false)
      return `${path}: objects must set additionalProperties to false`
    const properties = schema.properties ?? {}
    if (!isRecord(properties)) return `${path}: properties must be an object`
    for (const [name, child] of Object.entries(properties)) {
      const problem = schemaProblem(child, `${path}.${name}`, depth + 1)
      if (problem) return problem
    }
    const required = schema.required ?? []
    if (
      !Array.isArray(required) ||
      required.some(
        (name) => typeof name !== 'string' || !has(properties, name),
      )
    )
      return `${path}: required must name declared properties`
  } else if (
    schema.properties !== undefined ||
    schema.required !== undefined ||
    schema.additionalProperties !== undefined
  )
    return `${path}: object keywords on a non-object schema`
  if (schema.type === 'array') {
    if (schema.items === undefined) return `${path}: arrays must declare items`
    return schemaProblem(schema.items, `${path}[]`, depth + 1)
  }
  if (schema.items !== undefined) return `${path}: items on a non-array schema`
  return undefined
}

const same = (left: JsonValue, right: JsonValue): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

// A refused call names what would have been accepted, so the model can fix the argument instead of guessing again.
const MAX_LISTED = 40
/** The allowed field names once per object, or nothing when the list is too long. */
export function listed(values: string[]) {
  if (!values.length || values.length > MAX_LISTED) return ''
  const list = ` (allowed: ${values.join(', ')})`
  return list.length <= 800 ? list : ''
}

/**
 * Validates arguments with no coercion, defaults or unknown-key removal.
 * Returns the first problem, or undefined when the value conforms.
 */
export function argumentProblems(
  schema: JsonObject,
  value: unknown,
  limit = 20,
  path = '$',
): string[] {
  const problems: string[] = []
  const add = (message: string) => {
    if (problems.length < limit) problems.push(message)
  }
  function visit(
    node: JsonObject,
    input: unknown,
    at: string,
    one = false,
  ): void {
    if (problems.length >= limit) return
    const before = problems.length
    const emit = (message: string) => add(message)
    const type = node.type as string
    const actual =
      input === null
        ? 'null'
        : Array.isArray(input)
          ? 'array'
          : typeof input === 'number' && Number.isInteger(input)
            ? 'integer'
            : typeof input
    if (actual !== type && !(type === 'number' && actual === 'integer')) {
      emit(`${at}: expected ${type}, received ${actual}`)
      return
    }
    if (
      Array.isArray(node.enum) &&
      !node.enum.some((e) => same(e, input as JsonValue))
    )
      emit(
        `${at}: not an allowed value${listed(node.enum.map((e) => JSON.stringify(e)))}`,
      )
    if (node.const !== undefined && !same(node.const, input as JsonValue))
      emit(`${at}: not the required value`)
    if (typeof input === 'number') {
      if (!Number.isFinite(input)) emit(`${at}: not a finite number`)
      if (typeof node.minimum === 'number' && input < node.minimum)
        emit(`${at}: below minimum ${node.minimum}`)
      if (typeof node.maximum === 'number' && input > node.maximum)
        emit(`${at}: above maximum ${node.maximum}`)
    }
    if (typeof input === 'string') {
      if (typeof node.minLength === 'number' && input.length < node.minLength)
        emit(`${at}: too short (min ${node.minLength})`)
      if (typeof node.maxLength === 'number' && input.length > node.maxLength)
        emit(`${at}: too long (max ${node.maxLength})`)
    }
    if (one && problems.length > before) {
      problems.splice(before + 1)
      return
    }
    if (Array.isArray(input)) {
      if (typeof node.minItems === 'number' && input.length < node.minItems)
        emit(`${at}: too few items (min ${node.minItems})`)
      if (typeof node.maxItems === 'number' && input.length > node.maxItems)
        emit(`${at}: too many items (max ${node.maxItems})`)
      for (const [index, item] of input.entries()) {
        if (one && problems.length > before) break
        visit(node.items as JsonObject, item, `${at}[${index}]`, true)
      }
    }
    if (type === 'object') {
      const record = input as Record<string, unknown>
      const properties = (node.properties ?? {}) as Record<string, JsonObject>
      let listedKeys = false
      for (const key of Object.keys(record))
        if (!has(properties, key)) {
          const valid = Object.keys(properties)
          const places = placesFor(schema, key, record[key])
          // The one place that takes this very name beats a similar name here.
          const near = places.length === 1 ? undefined : suggestion(key, valid)
          const goes = near ? '' : goesIn(places)
          emit(
            `${at}: unknown field ${key.slice(0, 64)}${goes}${!listedKeys ? listed(valid) : ''}${near ? ` (suggestion: ${near})` : ''}`,
          )
          listedKeys = true
        }
      for (const name of (node.required ?? []) as string[])
        if (!has(record, name)) emit(`${at}: missing field ${name}`)
      for (const [name, child] of Object.entries(properties)) {
        if (one && problems.length > before) break
        if (has(record, name)) visit(child, record[name], `${at}.${name}`, one)
      }
    }
    if (one && problems.length > before + 1) problems.splice(before + 1)
  }
  visit(schema, value, path)
  return problems
}

export function argumentProblem(
  schema: JsonObject,
  value: unknown,
  path = '$',
): string | undefined {
  return argumentProblems(schema, value, 1, path)[0]
}

export { schemaMismatchMessage } from './schemaMismatchMessage'

export function argumentSizeMessage(): string {
  return L({
    ko: '인자는 64 KiB 이하의 JSON 객체여야 합니다.',
    en: 'Arguments must be a JSON object of at most 64 KiB.',
  })
}
