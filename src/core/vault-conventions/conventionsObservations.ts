import { compareConventionNames } from './conventionsSchema'

export type Count = { name: string; count: number }
export type LinkFolder = Count & { percent: number }
export type ValueDistribution = {
  values: (Count & { folders: Count[] })[]
  otherValues: number
  otherNotes: number
}
export type ValueShape =
  | 'link'
  | 'date'
  | 'time'
  | 'number'
  | 'boolean'
  | 'list'
type Shape = ValueShape | 'text' | 'other'
export type NameFormat =
  | 'YYYY-MM-DD'
  | 'YYYY-MM-DD title'
  | 'YYYY title'
  | 'numeric prefix'

export type ObservedProperty = ValueDistribution & {
  key: string
  noteCount: number
  dominantValue?: string
  shape?: ValueShape
  linkFolders: LinkFolder[]
  enumeration: boolean
  detail?: ValueDistribution
  variants: string[][]
}

export type ObservedFolder = {
  path: string
  noteCount: number
  nameFormat?: NameFormat
  properties: ObservedProperty[]
  dominantKeys: string[]
  /** Values of the property `tags`. */
  propertyTags: Count[]
  /** Tags in the text of the notes. */
  tags: Count[]
  templates: string[]
  subfolders: string[]
}

export type ConventionsAnalysis = {
  noteCount: number
  scannedCount: number
  elapsedMs: number
  skipped: boolean
  folderKind: { key: string; folders: { path: string; value: string }[] } | null
  commonProperties: { key: string; value: string }[]
  folders: ObservedFolder[]
  properties: ObservedProperty[]
  tags: (Count & { folders: Count[]; cooccurring: Count[] })[]
}

export const OBSERVATION_LIMITS = {
  notes: 50_000,
  label: 60,
  value: 30,
  enumValues: 12,
  enumValueLength: 20,
  folderValues: 8,
} as const

export function cleanObservation(
  text: string,
  max: number = OBSERVATION_LIMITS.label,
): string | undefined {
  const clean = text.replace(/[\p{Cc}\p{Zl}\p{Zp}\x60]/gu, ' ').trim()
  return clean && clean.length <= max ? clean : undefined
}

export function increment<K>(counts: Map<K, number>, key: K) {
  counts.set(key, (counts.get(key) ?? 0) + 1)
}

export function bucket<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  const existing = map.get(key)
  if (existing !== undefined) return existing
  const value = create()
  map.set(key, value)
  return value
}

export function ranked<K extends string>(
  counts: Map<K, number>,
): { name: K; count: number }[] {
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || compareConventionNames(a.name, b.name))
}

export function variantKey(value: string): string {
  return value.toLowerCase().replace(/[\s-]+/g, '')
}

export function atLeast80(count: number, total: number): boolean {
  return total > 0 && count * 5 >= total * 4
}

type Scalar = { raw: string; label?: string }
export type PropertySample = {
  key: string
  shape: Shape
  scalars: Scalar[]
  linkFolders: string[]
  enumeration: boolean
  textOrBoolean: boolean
}

function scalarShape(value: unknown): Shape {
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return 'number'
  if (typeof value !== 'string') return 'other'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'date'
  if (/^\d{2}:\d{2}$/.test(value)) return 'time'
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value))
    return 'number'
  if (/^(?:true|false)$/i.test(value)) return 'boolean'
  return 'text'
}

export function isLiteralLink(text: string): boolean {
  return text.includes('[[') || /\[[^\]]*\]\(/.test(text)
}

function scalarText(value: unknown): string | undefined {
  if (
    typeof value !== 'string' &&
    typeof value !== 'number' &&
    typeof value !== 'boolean'
  )
    return
  const text = String(value)
  if (text.includes('{{') || isLiteralLink(text)) return
  return text.trim() ? text : undefined
}

export function usableScalar(value: unknown): string | undefined {
  const text = scalarText(value)
  return text === undefined
    ? undefined
    : cleanObservation(text, OBSERVATION_LIMITS.value)
}

export function propertySample(
  key: string,
  value: unknown,
  linked: boolean,
  linkFolders: string[],
): PropertySample | undefined {
  const list = Array.isArray(value)
  const items: unknown[] = list ? value : [value]
  const present = items.filter(
    (item) => typeof item !== 'string' || !item.includes('{{'),
  )
  if (items.length && present.length === 0) return
  if (linked)
    return {
      key,
      shape: 'link',
      scalars: [],
      linkFolders,
      enumeration: false,
      textOrBoolean: false,
    }
  const shapes = present.map(scalarShape)
  const textOrBoolean =
    shapes.every((shape) => shape === 'text' || shape === 'boolean') &&
    !present.some((item) => typeof item === 'string' && isLiteralLink(item))
  const scalars = [
    ...new Set(present.flatMap((item) => scalarText(item) ?? [])),
  ]
  return {
    key,
    shape: list ? 'list' : (shapes[0] ?? 'other'),
    scalars: scalars.map((raw) => ({
      raw,
      label: cleanObservation(raw, OBSERVATION_LIMITS.value),
    })),
    linkFolders: [],
    textOrBoolean,
    enumeration:
      textOrBoolean &&
      scalars.every(
        (raw) => raw.trim().length <= OBSERVATION_LIMITS.enumValueLength,
      ),
  }
}

export type ValueTally = {
  label?: string
  notes: number[]
  folders: Map<string, number>
}
export type PropertyTally = {
  noteCount: number
  shapes: Map<Shape, number>
  links: Map<string, number>
  values: Map<string, ValueTally>
  enumeration: boolean
  textOrBoolean: boolean
}
export type PropertyTallies = Map<string, PropertyTally>

export function tallyProperty(
  tallies: PropertyTallies,
  sample: PropertySample,
  note: number,
  folders: string[] = [],
) {
  const tally = bucket(
    tallies,
    sample.key,
    (): PropertyTally => ({
      noteCount: 0,
      shapes: new Map(),
      links: new Map(),
      values: new Map(),
      enumeration: true,
      textOrBoolean: true,
    }),
  )
  tally.noteCount++
  tally.enumeration &&= sample.enumeration
  tally.textOrBoolean &&= sample.textOrBoolean
  increment(tally.shapes, sample.shape)
  for (const folder of sample.linkFolders) increment(tally.links, folder)
  for (const { raw, label } of sample.scalars) {
    const stats = bucket(
      tally.values,
      raw,
      (): ValueTally => ({ label, notes: [], folders: new Map() }),
    )
    stats.notes.push(note)
    for (const folder of folders) increment(stats.folders, folder)
  }
}
