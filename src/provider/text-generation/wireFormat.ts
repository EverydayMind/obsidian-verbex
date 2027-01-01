import type { TextGenerationFormat } from '../../../contracts/text-generation-v1'
import type { ResponseFormat } from '../../types/llm/request'

/** Keywords that OpenAI's strict mode accepts and that cannot loosen it. */
const STRICT_KEYWORDS: ReadonlySet<string> = new Set([
  'type',
  'title',
  'description',
  'enum',
  'const',
  'items',
  'anyOf',
  'properties',
  'required',
  'additionalProperties',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A service refuses a strict schema that leaves a property open or optional. */
function canBeStrict(schema: unknown): boolean {
  if (!isRecord(schema)) return false
  if (!Object.keys(schema).every((key) => STRICT_KEYWORDS.has(key)))
    return false
  const { type, anyOf, properties, required } = schema
  if (anyOf !== undefined) {
    if (!Array.isArray(anyOf) || !anyOf.length || !anyOf.every(canBeStrict))
      return false
  } else if (type === undefined) return false
  const types: unknown[] = Array.isArray(type) ? type : [type]
  if (types.includes('array') ? !canBeStrict(schema.items) : 'items' in schema)
    return false
  if (!types.includes('object')) return properties === undefined
  if (!isRecord(properties) || !Array.isArray(required)) return false
  const keys = Object.keys(properties)
  return (
    schema.additionalProperties === false &&
    required.length === keys.length &&
    keys.every((key) => required.includes(key)) &&
    Object.values(properties).every(canBeStrict)
  )
}

/** What a service with schema support makes of the format. */
export function schemaUse(
  format: TextGenerationFormat | undefined,
): 'enforced' | 'hint' | 'not-sent' {
  const wire = wireFormat(format)
  if (wire?.type !== 'json_schema') return 'not-sent'
  return wire.json_schema.strict ? 'enforced' : 'hint'
}

/** Without `strict` the services take a schema as a hint, not as a rule. */
export function wireFormat(
  format: TextGenerationFormat | undefined,
): ResponseFormat | undefined {
  if (format?.type !== 'json_schema') return undefined
  const schema = structuredClone(format.schema) as Record<string, unknown>
  return {
    type: 'json_schema',
    json_schema: {
      name: format.name,
      ...(schema.type === 'object' && canBeStrict(schema)
        ? { strict: true }
        : {}),
      schema,
    },
  }
}
