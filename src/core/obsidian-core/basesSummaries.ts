import { type BasesPropertyId, parseYaml } from 'obsidian'

import { L } from '../../i18n/modelText'

export const BUILTIN_BASE_SUMMARY_NAMES = [
  'Sum',
  'Average',
  'Min',
  'Max',
  'Median',
  'Range',
  'Stddev',
  'Filled',
  'Empty',
  'Unique',
] as const

const BUILTIN_SUMMARY_SET = new Set<string>(BUILTIN_BASE_SUMMARY_NAMES)
const PROPERTY_PREFIXES = ['formula.', 'file.', 'note.'] as const

export type BaseSummarySpecItem = {
  propertyId: BasesPropertyId
  rawProperty: string
  summaryKey: string
  /** False when derived from Base file YAML rather than explicit tool arguments. */
  explicit?: boolean
}

export type EvaluatedSummaryItem = {
  propertyId: string
  displayName: string
  summaryKey: string
  value: string
  reason?: string
}

export type EvaluatedSummarySet = {
  items: EvaluatedSummaryItem[]
  rowCount: number
  privateExcluded: number
}

export type SummarySpecParseResult =
  | { ok: true; items: BaseSummarySpecItem[] }
  | { ok: false; message: string }

export type BaseSummaryPlanResult =
  | {
      ok: true
      explicitItems: BaseSummarySpecItem[] | undefined
      viewSummaries:
        | ReadonlyMap<number, readonly BaseSummarySpecItem[]>
        | undefined
      skippedFacts: string[]
      hasSummaries: boolean
    }
  | { ok: false; message: string }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function collectCustomSummaryNames(
  baseObj: Record<string, unknown>,
): string[] {
  if (!isPlainRecord(baseObj.summaries)) return []
  return Object.keys(baseObj.summaries).filter(
    (name) => name.trim().length > 0 && !BUILTIN_SUMMARY_SET.has(name),
  )
}

export function normalizeSummaryPropertyId(
  rawProp: string,
): BasesPropertyId | null {
  const prop = rawProp.trim()
  if (prop.length === 0) return null
  for (const prefix of PROPERTY_PREFIXES) {
    if (prop.startsWith(prefix)) {
      return prop.length > prefix.length ? (prop as BasesPropertyId) : null
    }
  }
  if (prop.includes('.')) return null
  return `note.${prop}` as BasesPropertyId
}

export function summaryExamplePropertyKey(rawId: string): string | null {
  const canonical = normalizeSummaryPropertyId(rawId)
  if (!canonical) return null
  if (canonical.startsWith('note.')) {
    const bare = canonical.slice('note.'.length)
    if (normalizeSummaryPropertyId(bare) === canonical) {
      return bare
    }
  }
  return canonical
}

function allowedNamesList(customNames: readonly string[]): string {
  return [...BUILTIN_BASE_SUMMARY_NAMES, ...customNames].join(', ')
}

export function parseSummarySpec(
  raw: unknown,
  customNames: readonly string[] = [],
): SummarySpecParseResult {
  const allowedList = allowedNamesList(customNames)
  if (!isPlainRecord(raw)) {
    return {
      ok: false,
      message: L({
        ko: `INVALID: summaries는 {"속성": "요약 이름"} 객체여야 합니다. 허용 요약 이름: ${allowedList}`,
        en: `INVALID: summaries must be an object mapping property names to summary names, e.g. {"budget": "Sum"}. Allowed summary names: ${allowedList}`,
      }),
    }
  }

  const allowedSet = new Set<string>([
    ...BUILTIN_BASE_SUMMARY_NAMES,
    ...customNames,
  ])
  const items: BaseSummarySpecItem[] = []

  for (const [rawProp, rawVal] of Object.entries(raw)) {
    if (typeof rawVal !== 'string' || rawVal.trim().length === 0) {
      return {
        ok: false,
        message: L({
          ko: `INVALID: summaries["${rawProp}"] 값은 비어 있지 않은 문자열이어야 합니다. 허용 요약 이름: ${allowedList}`,
          en: `INVALID: summaries["${rawProp}"] must be a non-empty string. Allowed summary names: ${allowedList}`,
        }),
      }
    }
    const propertyId = normalizeSummaryPropertyId(rawProp)
    if (!propertyId) {
      return {
        ok: false,
        message: L({
          ko: `INVALID: summaries 속성 이름 "${rawProp}"이(가) 올바르지 않습니다. 점 없는 이름이나 note./formula./file. 접두를 쓰세요.`,
          en: `INVALID: invalid summary property name "${rawProp}". Use a bare property name or prefix with note., formula., or file.`,
        }),
      }
    }
    const summaryKey = rawVal.trim()
    if (!allowedSet.has(summaryKey)) {
      return {
        ok: false,
        message: L({
          ko: `INVALID: 알 수 없는 요약 이름 "${summaryKey}" (속성 "${rawProp}"). 허용 요약 이름: ${allowedList}`,
          en: `INVALID: unknown summary name "${summaryKey}" for property "${rawProp}". Allowed summary names: ${allowedList}`,
        }),
      }
    }
    items.push({ propertyId, rawProperty: rawProp.trim(), summaryKey })
  }

  return { ok: true, items }
}

export function resolveBaseSummaryPlan(
  definition: string,
  requestedView: string | undefined,
  argsSummaries: unknown,
): BaseSummaryPlanResult {
  let parsedYaml: unknown = null
  let yamlValid = false
  try {
    parsedYaml = parseYaml(definition)
    yamlValid = true
  } catch {
    yamlValid = false
  }

  const baseObj = yamlValid && isPlainRecord(parsedYaml) ? parsedYaml : {}
  const customNames = collectCustomSummaryNames(baseObj)

  if (argsSummaries !== undefined) {
    const parsed = parseSummarySpec(argsSummaries, customNames)
    if (!parsed.ok) return parsed
    return {
      ok: true,
      explicitItems: parsed.items.map((item) => ({ ...item, explicit: true })),
      viewSummaries: undefined,
      skippedFacts: [],
      hasSummaries: parsed.items.length > 0,
    }
  }

  if (!yamlValid) {
    return {
      ok: true,
      explicitItems: undefined,
      viewSummaries: undefined,
      skippedFacts: [],
      hasSummaries: false,
    }
  }

  const rawViews: { view: Record<string, unknown>; index: number }[] =
    Array.isArray(baseObj.views) && baseObj.views.length > 0
      ? baseObj.views
          .filter(isPlainRecord)
          .map((view, index) => ({ view, index }))
      : [{ view: { type: 'table' }, index: 0 }]

  const trimmedView = requestedView?.trim()
  const targetViews = trimmedView
    ? rawViews.filter(
        ({ view }) =>
          typeof view.name === 'string' &&
          view.name.localeCompare(trimmedView, undefined, {
            sensitivity: 'accent',
          }) === 0,
      )
    : rawViews

  const allowedSet = new Set<string>([
    ...BUILTIN_BASE_SUMMARY_NAMES,
    ...customNames,
  ])
  const viewSummaries = new Map<number, BaseSummarySpecItem[]>()
  const skippedFacts: string[] = []
  const seenSkipped = new Set<string>()

  for (const { view, index } of targetViews) {
    if (view.summaries === undefined || !isPlainRecord(view.summaries)) {
      continue
    }
    const items: BaseSummarySpecItem[] = []
    for (const [rawProp, rawVal] of Object.entries(view.summaries)) {
      if (typeof rawVal !== 'string' || rawVal.trim().length === 0) {
        const label = typeof rawVal === 'string' ? '(empty)' : String(rawVal)
        const fact = `summary name ${label} in the Base file is not a Bases summary; skipped`
        if (!seenSkipped.has(fact)) {
          seenSkipped.add(fact)
          skippedFacts.push(fact)
        }
        continue
      }
      const summaryKey = rawVal.trim()
      if (!allowedSet.has(summaryKey)) {
        const fact = `summary name ${summaryKey} in the Base file is not a Bases summary; skipped`
        if (!seenSkipped.has(fact)) {
          seenSkipped.add(fact)
          skippedFacts.push(fact)
        }
        continue
      }
      const propertyId = normalizeSummaryPropertyId(rawProp)
      if (!propertyId) continue
      items.push({
        propertyId,
        rawProperty: rawProp.trim(),
        summaryKey,
        explicit: false,
      })
    }
    if (items.length > 0) {
      viewSummaries.set(index, items)
    }
  }

  return {
    ok: true,
    explicitItems: undefined,
    viewSummaries: viewSummaries.size > 0 ? viewSummaries : undefined,
    skippedFacts,
    hasSummaries: viewSummaries.size > 0,
  }
}
