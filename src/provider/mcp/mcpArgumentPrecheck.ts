import { suggestion } from '../../core/tools/argumentSuggestion'
import { schemaMismatchMessage } from '../interop/schemaMismatchMessage'
import { listed } from '../interop/schemaSubset'

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const has = (value: object, key: string) =>
  Boolean(Object.prototype.hasOwnProperty.call(value, key))

/** Only reject constraints whose meaning is unambiguous at the root. */
export function mcpArgumentPrecheck(
  schema: unknown,
  args: unknown,
): string | undefined {
  if (!record(schema) || schema.type !== 'object' || !record(args)) return
  if (
    schema.$schema !== undefined &&
    (typeof schema.$schema !== 'string' ||
      !/^https?:\/\/json-schema\.org\/(?:draft-07\/schema|draft\/(?:2019-09|2020-12)\/schema)#?$/.test(
        schema.$schema,
      ))
  )
    return
  if (
    [
      '$ref',
      'allOf',
      'anyOf',
      'oneOf',
      'not',
      'if',
      'then',
      'else',
      'dependentRequired',
      'dependentSchemas',
      'unevaluatedProperties',
      'patternProperties',
      'propertyNames',
    ].some((key) => has(schema, key))
  )
    return
  if (schema.properties !== undefined && !record(schema.properties)) return
  if (
    schema.required !== undefined &&
    (!Array.isArray(schema.required) ||
      schema.required.some((key: unknown) => typeof key !== 'string'))
  )
    return
  const properties = schema.properties ?? {}
  const required = Array.isArray(schema.required)
    ? (schema.required as unknown[]).filter(
        (key): key is string => typeof key === 'string',
      )
    : []
  if (
    record(schema.additionalProperties) ||
    !required.every((key) => has(properties, key))
  )
    return
  // Same dialect and order as the host schema check: unknown keys first, the
  // allowed names once per object, then missing required keys.
  const problems: string[] = []
  if (schema.additionalProperties === false) {
    const valid = Object.keys(properties)
    for (const key of Object.keys(args)) {
      if (has(properties, key)) continue
      const near = suggestion(key, valid)
      problems.push(
        `$: unknown field ${key.slice(0, 64)}${problems.length ? '' : listed(valid)}${near ? ` (suggestion: ${near.slice(0, 64)})` : ''}`,
      )
    }
  }
  for (const key of new Set(required)) {
    const property = properties[key]
    if (!has(args, key) && !(record(property) && has(property, 'default')))
      problems.push(`$: missing field ${key.slice(0, 64)}`)
  }
  return problems.length ? schemaMismatchMessage(problems) : undefined
}
