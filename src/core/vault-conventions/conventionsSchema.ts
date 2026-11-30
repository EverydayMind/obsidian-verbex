import { z } from 'zod'

import { normalizeVaultPathKey } from '../../security/vaultPathPolicy'

export { VAULT_CONVENTIONS_PATH } from '../../constants'
export const MAX_CONVENTIONS_BYTES = 128 * 1024
export const CONVENTIONS_LIMITS = {
  meaning: 300,
  alias: 40,
  aliases: 10,
  rule: 300,
  rules: 50,
  value: 60,
  values: 40,
  folders: 200,
  properties: 200,
  tags: 300,
  edits: 60,
} as const

const singleLine = (text: string) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text)
export const conventionLine = (max?: number) => {
  const base = z.string()
  return (max === undefined ? base : base.max(max)).refine(
    singleLine,
    'Use one line without control characters',
  )
}
const nonBlank = (text: string) => text.trim().length > 0
const label = (max?: number) =>
  conventionLine(max).refine(nonBlank, 'Enter a non-empty value')

export const folderKey = (path: string) => normalizeVaultPathKey(path.trim())
export const propertyKey = (key: string) => key.trim().toLowerCase()
export const tagName = (tag: string) => tag.trim().replace(/^#+/, '').trim()
export const tagKey = (tag: string) => tagName(tag).toLowerCase()
export const folderField = label()
  .refine(
    (path) =>
      !/^[A-Za-z]:/.test(path.trim()) && !/(^|[/\\])\.\.($|[/\\])/.test(path),
    'Enter a Vault-relative folder path',
  )
  .transform(folderKey)
  .refine(
    (path) => path !== '' && path !== '/' && path !== '.',
    'Enter a folder path',
  )
export const propertyField = label().transform((key) => key.trim())
export const tagField = label()
  .transform(tagName)
  .refine(nonBlank, 'Enter a tag name')
export const valueField = label(CONVENTIONS_LIMITS.value)
export const ruleField = label(CONVENTIONS_LIMITS.rule)

export const meaningField = conventionLine(
  CONVENTIONS_LIMITS.meaning,
).optional()
export const aliasesField = z
  .array(label(CONVENTIONS_LIMITS.alias))
  .max(CONVENTIONS_LIMITS.aliases)
  .optional()
const description = { meaning: meaningField, aliases: aliasesField }

export function hasDescription(entry: {
  meaning?: string
  aliases?: string[]
}) {
  return Boolean(entry.meaning?.trim()) || Boolean(entry.aliases?.length)
}

function unique<S extends z.ZodType>(
  schema: S,
  max: number,
  key: (item: z.output<S>) => string,
) {
  return z
    .array(schema)
    .max(max)
    .superRefine((items, ctx) => {
      const seen = new Set<string>()
      items.forEach((item, index) => {
        const id = key(item)
        if (seen.has(id))
          ctx.addIssue({
            code: 'custom',
            path: [index],
            message: 'Duplicate entry',
          })
        seen.add(id)
      })
    })
}

const valueSchema = z
  .object({ value: valueField, ...description })
  .strict()
  .refine(hasDescription, 'Enter a meaning or alias')
const propertySchema = z
  .object({
    key: propertyField,
    ...description,
    values: unique(
      valueSchema,
      CONVENTIONS_LIMITS.values,
      (item) => item.value,
    ).optional(),
  })
  .strict()
  .refine(
    (item) => hasDescription(item) || !!item.values?.length,
    'Enter a meaning, alias, or value',
  )
const propertiesSchema = unique(
  propertySchema,
  CONVENTIONS_LIMITS.properties,
  (item) => propertyKey(item.key),
)
const folderSchema = z
  .object({
    path: folderField,
    ...description,
    properties: propertiesSchema.optional(),
  })
  .strict()
  .refine(
    (item) => hasDescription(item) || !!item.properties?.length,
    'Enter a meaning, alias, or property',
  )
const tagSchema = z
  .object({ tag: tagField, ...description })
  .strict()
  .refine(hasDescription, 'Enter a meaning or alias')

export const vaultConventionsSchema = z
  .object({
    version: z.literal(1),
    folders: unique(folderSchema, CONVENTIONS_LIMITS.folders, (item) =>
      folderKey(item.path),
    ),
    properties: propertiesSchema,
    tags: unique(tagSchema, CONVENTIONS_LIMITS.tags, (item) =>
      tagKey(item.tag),
    ),
    rules: z.array(ruleField).max(CONVENTIONS_LIMITS.rules),
  })
  .strict()

export type VaultConventions = z.infer<typeof vaultConventionsSchema>
export type ConventionFolder = VaultConventions['folders'][number]
export type ConventionProperty = VaultConventions['properties'][number]
export type ConventionValue = NonNullable<ConventionProperty['values']>[number]
export type ConventionTag = VaultConventions['tags'][number]
export type ParseVaultConventionsResult =
  | { status: 'ok'; doc: VaultConventions }
  | { status: 'invalid' | 'unknown_version' | 'too_large'; reason: string }

export function conventionsByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

export function parseVaultConventions(
  text: string,
): ParseVaultConventionsResult {
  if (conventionsByteLength(text) > MAX_CONVENTIONS_BYTES)
    return { status: 'too_large', reason: 'Maximum size is 128 KiB' }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { status: 'invalid', reason: 'Invalid JSON' }
  }
  if (
    data !== null &&
    typeof data === 'object' &&
    'version' in data &&
    data.version !== 1
  )
    return {
      status: 'unknown_version',
      reason: 'Unsupported conventions version',
    }
  const parsed = vaultConventionsSchema.safeParse(data)
  if (parsed.success) return { status: 'ok', doc: parsed.data }
  const issue = parsed.error.issues[0]
  return {
    status: 'invalid',
    reason: [issue.path.join('.'), issue.message].filter(Boolean).join(': '),
  }
}

export function compareConventionNames(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function ordered<T>(items: T[], key: (item: T) => string): T[] {
  return [...items].sort((a, b) => compareConventionNames(key(a), key(b)))
}

function describe(entry: { meaning?: string; aliases?: string[] }) {
  return {
    meaning: entry.meaning === '' ? undefined : entry.meaning,
    aliases: entry.aliases?.length ? entry.aliases : undefined,
  }
}

function serializeProperties(items: ConventionProperty[]) {
  return ordered(items, (item) => item.key).map((item) => ({
    key: item.key,
    ...describe(item),
    values: item.values?.length
      ? item.values.map((value) => ({ value: value.value, ...describe(value) }))
      : undefined,
  }))
}

export function serializeVaultConventions(doc: VaultConventions): string {
  const parsed = vaultConventionsSchema.parse(doc)
  const canonical = {
    version: 1,
    folders: ordered(parsed.folders, (item) => item.path).map((item) => ({
      path: item.path,
      ...describe(item),
      properties: item.properties?.length
        ? serializeProperties(item.properties)
        : undefined,
    })),
    properties: serializeProperties(parsed.properties),
    tags: ordered(parsed.tags, (item) => item.tag).map((item) => ({
      tag: item.tag,
      ...describe(item),
    })),
    rules: parsed.rules,
  }
  const text = JSON.stringify(canonical, null, 2) + '\n'
  if (conventionsByteLength(text) > MAX_CONVENTIONS_BYTES)
    throw new RangeError('Serialized conventions exceed 128 KiB')
  return text
}
