import type { RequestTool } from '../../types/llm/request'
import type { ToolCall } from '../../types/llm/response'

export const RESERVED_PROPERTY_NAMES = [
  'type',
  'description',
  'nullable',
  'required',
  'properties',
] as const

export function aliasesReservedSchemaNames(modelName: string): boolean {
  return /gemma/i.test(modelName)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function copyJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyJson)
  if (!isPlainObject(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, copyJson(child)]),
  )
}

const branchKeywords = ['anyOf', 'oneOf', 'allOf'] as const

type ToolParameters = RequestTool['function']['parameters']

export function aliasReservedPropertyNames(
  schema: ToolParameters,
): ToolParameters
export function aliasReservedPropertyNames(schema: unknown): unknown
export function aliasReservedPropertyNames(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(aliasReservedPropertyNames)
  if (!isPlainObject(schema)) return schema

  const properties = isPlainObject(schema.properties) ? schema.properties : {}
  const aliases = new Map<string, string>()
  for (const name of RESERVED_PROPERTY_NAMES) {
    const alias = name + '_'
    if (Object.hasOwn(properties, name) && !Object.hasOwn(properties, alias)) {
      aliases.set(name, alias)
    }
  }

  return Object.fromEntries(
    Object.entries(schema).map(([key, value]) => {
      switch (key) {
        case 'properties':
        case '$defs':
        case 'definitions':
          if (!isPlainObject(value)) return [key, copyJson(value)]
          return [
            key,
            Object.fromEntries(
              Object.entries(value).map(([name, child]) => [
                key === 'properties' ? (aliases.get(name) ?? name) : name,
                aliasReservedPropertyNames(child),
              ]),
            ),
          ]
        case 'required':
          return [
            key,
            Array.isArray(value)
              ? value.map((name: unknown) =>
                  typeof name === 'string'
                    ? (aliases.get(name) ?? name)
                    : copyJson(name),
                )
              : copyJson(value),
          ]
        case 'items':
        case 'prefixItems':
        case 'anyOf':
        case 'oneOf':
        case 'allOf':
        case 'additionalProperties':
          return [key, aliasReservedPropertyNames(value)]
        default:
          return [key, copyJson(value)]
      }
    }),
  )
}

export function aliasRequestTools(tools: RequestTool[]): RequestTool[] {
  return tools.map((tool) => ({
    ...tool,
    function: {
      ...tool.function,
      parameters: aliasReservedPropertyNames(tool.function.parameters),
    },
  }))
}

function restoreObject(
  args: Record<string, unknown>,
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const properties = isPlainObject(schema.properties) ? schema.properties : {}
  let changed = false
  const entries = Object.entries(args).map<[string, unknown]>(
    ([key, value]) => {
      const name =
        RESERVED_PROPERTY_NAMES.find(
          (name) =>
            key === name + '_' &&
            Object.hasOwn(properties, name) &&
            !Object.hasOwn(properties, key) &&
            !Object.hasOwn(args, name),
        ) ?? key
      const propertySchema = Object.hasOwn(properties, name)
        ? properties[name]
        : schema.additionalProperties
      const restored = restoreReservedPropertyNames(value, propertySchema)
      changed ||= name !== key || !Object.is(restored, value)
      return [name, restored]
    },
  )
  return changed ? Object.fromEntries(entries) : args
}

function restoreArray(
  args: unknown[],
  schema: Record<string, unknown>,
): unknown[] {
  const { items, prefixItems } = schema
  const restored = args.map((value, index) => {
    const itemSchema: unknown =
      Array.isArray(prefixItems) && index < prefixItems.length
        ? prefixItems[index]
        : Array.isArray(items)
          ? items[index]
          : items
    return restoreReservedPropertyNames(value, itemSchema)
  })
  return restored.some((value, index) => !Object.is(value, args[index]))
    ? restored
    : args
}

export function restoreReservedPropertyNames(
  args: unknown,
  schema: unknown,
): unknown {
  if (!isPlainObject(schema)) return args

  let restored: unknown
  if (Array.isArray(args)) restored = restoreArray(args, schema)
  else if (isPlainObject(args)) restored = restoreObject(args, schema)
  else return args

  for (const keyword of branchKeywords) {
    const branches = schema[keyword]
    if (!Array.isArray(branches)) continue
    for (const branch of branches) {
      restored = restoreReservedPropertyNames(restored, branch)
    }
  }
  return restored
}

export function restoreToolCallArguments(
  call: ToolCall,
  tools: RequestTool[],
): ToolCall {
  const tool = tools.find(
    ({ function: { name } }) => name === call.function.name,
  )
  if (!tool || call.function.arguments === undefined) return call

  let args: unknown
  try {
    args = JSON.parse(call.function.arguments)
  } catch {
    return call
  }
  if (!isPlainObject(args)) return call

  const restored = restoreReservedPropertyNames(args, tool.function.parameters)
  return restored === args
    ? call
    : {
        ...call,
        function: { ...call.function, arguments: JSON.stringify(restored) },
      }
}

// Resolve all schemas that can describe the same value before renaming a key.
function aliasArguments(args: unknown, schemas: unknown[]): unknown {
  const expanded: Record<string, unknown>[] = []
  const visit = (schema: unknown): void => {
    if (!isPlainObject(schema)) return
    expanded.push(schema)
    for (const keyword of branchKeywords) {
      const branches = schema[keyword]
      if (Array.isArray(branches)) branches.forEach(visit)
    }
  }
  schemas.forEach(visit)
  if (Array.isArray(args)) {
    const arrayArgs: unknown[] = args
    const values = arrayArgs.map((value, index) =>
      aliasArguments(
        value,
        expanded.map((schema) => {
          const { items, prefixItems } = schema
          const itemSchema: unknown =
            Array.isArray(prefixItems) && index < prefixItems.length
              ? prefixItems[index]
              : Array.isArray(items)
                ? items[index]
                : items
          return itemSchema
        }),
      ),
    )
    return values.some((value, index) => value !== arrayArgs[index])
      ? values
      : arrayArgs
  }
  if (!isPlainObject(args)) return args
  const objectSchemas = expanded.filter(
    (schema) =>
      schema.type === undefined ||
      schema.type === 'object' ||
      (Array.isArray(schema.type) && schema.type.includes('object')),
  )
  let changed = false
  const entries = Object.entries(args).map(
    ([key, value]): [string, unknown] => {
      const alias = key + '_'
      const properties = objectSchemas.map((schema) =>
        isPlainObject(schema.properties) ? schema.properties : {},
      )
      const rename =
        RESERVED_PROPERTY_NAMES.some((name) => name === key) &&
        properties.some((props) => Object.hasOwn(props, key)) &&
        !properties.some((props) => Object.hasOwn(props, alias)) &&
        !Object.hasOwn(args, alias)
      const childSchemas = objectSchemas.map((schema, index) =>
        Object.hasOwn(properties[index], key)
          ? properties[index][key]
          : schema.additionalProperties,
      )
      const child = aliasArguments(value, childSchemas)
      changed ||= rename || child !== value
      return [rename ? alias : key, child]
    },
  )
  return changed ? Object.fromEntries(entries) : args
}

export function aliasToolCallArguments<
  T extends { function: { name: string; arguments?: string } },
>(call: T, tools: RequestTool[]): T {
  const tool = tools.find(
    ({ function: { name } }) => name === call.function.name,
  )
  if (!tool || call.function.arguments === undefined) return call
  let args: unknown
  try {
    args = JSON.parse(call.function.arguments)
  } catch {
    return call
  }
  if (!isPlainObject(args)) return call
  const aliased = aliasArguments(args, [tool.function.parameters])
  return aliased === args
    ? call
    : {
        ...call,
        function: { ...call.function, arguments: JSON.stringify(aliased) },
      }
}
