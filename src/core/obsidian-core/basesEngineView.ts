import {
  type BasesEntry,
  type BasesPropertyId,
  type BasesQueryResult,
  BasesView,
  type BasesViewConfig,
  type QueryController,
} from 'obsidian'

import { t } from '../../i18n'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import type { EvaluatedProperty } from './basesEngineResult'
import type {
  BaseSummarySpecItem,
  EvaluatedSummaryItem,
  EvaluatedSummarySet,
} from './basesSummaries'

export const VERBEX_BASES_VIEW_TYPE = 'verbex-reader'

export type RawEvaluatedEntry = {
  path: string
  values: string[]
}

export type RawEvaluatedGroup = {
  key: string | null
  entries: RawEvaluatedEntry[]
  summary?: EvaluatedSummarySet
}

export type RawViewSnapshot = {
  properties: EvaluatedProperty[]
  entries: RawEvaluatedEntry[]
  groups: RawEvaluatedGroup[]
  hasGroupByHint: boolean
  wholeSummary?: EvaluatedSummarySet
  summaryApiUnavailable?: boolean
}

export type PendingBasesRequest = {
  settled: boolean
  /** Set when Bases created a Verbex view inside this request's element. */
  viewCreated?: boolean
  summaries?: readonly BaseSummarySpecItem[]
  resolve: (snapshot: RawViewSnapshot) => void
}

function safeValueString(value: unknown): string {
  if (value == null) return ''
  try {
    if (typeof value === 'string') return value
    if (typeof value === 'number' || typeof value === 'boolean')
      return String(value)
    if (
      typeof value === 'object' &&
      'isTruthy' in value &&
      typeof (value as { toString?: () => string }).toString === 'function'
    ) {
      const text = (value as { toString: () => string }).toString()
      return text === 'null' ? '' : text
    }
    const toText = (value as { toString?: unknown }).toString
    return typeof toText === 'function' ? String(toText.call(value)) : ''
  } catch {
    return ''
  }
}

function readEntryValues(
  entry: BasesEntry,
  propIds: readonly BasesPropertyId[],
): string[] {
  return propIds.map((prop) => {
    try {
      const value = entry.getValue(prop)
      return safeValueString(value)
    } catch {
      return ''
    }
  })
}

function isNullBasesValue(value: unknown): boolean {
  if (value == null) return true
  if (
    typeof value === 'object' &&
    'isTruthy' in value &&
    typeof (value as { isTruthy?: unknown }).isTruthy === 'function' &&
    typeof (value as { toString?: unknown }).toString === 'function'
  ) {
    try {
      return (
        !(value as { isTruthy: () => boolean }).isTruthy() &&
        (value as { toString: () => string }).toString() === 'null'
      )
    } catch {
      return false
    }
  }
  return false
}

function anyRowHasProperty(
  entries: readonly BasesEntry[],
  propId: BasesPropertyId,
): boolean {
  for (const entry of entries) {
    try {
      if (!isNullBasesValue(entry.getValue(propId))) return true
    } catch {
      // Ignore row-level property read failures.
    }
  }
  return false
}

function findMissingExplicitProperties(
  summaries: readonly BaseSummarySpecItem[],
  viewProperties: ReadonlySet<string>,
  publicAllEntries: readonly BasesEntry[],
): Set<string> {
  const missing = new Set<string>()
  if (publicAllEntries.length === 0) return missing
  for (const spec of summaries) {
    if (spec.explicit === false) continue
    if (viewProperties.has(spec.propertyId)) continue
    if (!anyRowHasProperty(publicAllEntries, spec.propertyId)) {
      missing.add(spec.propertyId)
    }
  }
  return missing
}

function readDisplayName(
  config: BasesViewConfig | undefined,
  prop: BasesPropertyId,
): string {
  try {
    const name = config?.getDisplayName?.(prop)
    return typeof name === 'string' && name.length > 0 ? name : prop
  } catch {
    return prop
  }
}

function readSummaryDisplayName(
  config: BasesViewConfig | undefined,
  item: BaseSummarySpecItem,
): string {
  try {
    const name = config?.getDisplayName?.(item.propertyId)
    if (
      typeof name === 'string' &&
      name.length > 0 &&
      name !== item.propertyId
    ) {
      return name
    }
  } catch {
    // Fall back to property name without prefix.
  }
  return (
    item.propertyId.replace(/^(?:note|formula|file)\./, '') || item.rawProperty
  )
}

function readSummaryValue(
  data: BasesQueryResult,
  controller: QueryController | undefined,
  entries: BasesEntry[],
  item: BaseSummarySpecItem,
  displayName: string,
): EvaluatedSummaryItem {
  if (typeof data?.getSummaryValue !== 'function' || !controller) {
    return {
      propertyId: item.propertyId,
      displayName,
      summaryKey: item.summaryKey,
      value: '',
      reason: 'getSummaryValue unavailable',
    }
  }
  try {
    const raw = data.getSummaryValue(
      controller,
      entries,
      item.propertyId,
      item.summaryKey,
    )
    if (raw == null) {
      return {
        propertyId: item.propertyId,
        displayName,
        summaryKey: item.summaryKey,
        value: '',
        reason: 'null',
      }
    }
    const toStr = (raw as { toString?: unknown }).toString
    const text =
      typeof toStr === 'function' ? String(toStr.call(raw)) : String(raw)
    if (text === '' || text === 'null') {
      return {
        propertyId: item.propertyId,
        displayName,
        summaryKey: item.summaryKey,
        value: '',
        reason: 'null',
      }
    }
    return {
      propertyId: item.propertyId,
      displayName,
      summaryKey: item.summaryKey,
      value: text,
    }
  } catch (error) {
    return {
      propertyId: item.propertyId,
      displayName,
      summaryKey: item.summaryKey,
      value: '',
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}

function computeSummarySet(
  data: BasesQueryResult,
  config: BasesViewConfig | undefined,
  controller: QueryController | undefined,
  rawEntries: readonly BasesEntry[],
  summaries: readonly BaseSummarySpecItem[] | undefined,
  missingExplicitProperties: ReadonlySet<string>,
  options?: { keepWhenEmpty?: boolean },
): EvaluatedSummarySet | undefined {
  if (!summaries || summaries.length === 0) return undefined
  const publicEntries = rawEntries.filter(
    (entry) => !isAiPrivatePath(entry.file.path),
  )
  const privateExcluded = rawEntries.length - publicEntries.length
  if (publicEntries.length === 0) {
    if (!options?.keepWhenEmpty) return undefined
    const reason =
      typeof data?.getSummaryValue !== 'function' || !controller
        ? 'getSummaryValue unavailable'
        : 'no rows to summarize'
    return {
      items: summaries.map((item) => ({
        propertyId: item.propertyId,
        displayName: readSummaryDisplayName(config, item),
        summaryKey: item.summaryKey,
        value: '',
        reason,
      })),
      rowCount: 0,
      privateExcluded,
    }
  }
  const items = summaries.map((item) => {
    const displayName = readSummaryDisplayName(config, item)
    if (
      item.explicit !== false &&
      missingExplicitProperties.has(item.propertyId)
    ) {
      return {
        propertyId: item.propertyId,
        displayName,
        summaryKey: item.summaryKey,
        value: '',
        reason: `no row of this view has property ${item.rawProperty}`,
      }
    }
    return readSummaryValue(data, controller, publicEntries, item, displayName)
  })
  return {
    items,
    rowCount: publicEntries.length,
    privateExcluded,
  }
}

export function extractViewSnapshot(
  data: BasesQueryResult,
  config?: BasesViewConfig,
  controller?: QueryController,
  summaries?: readonly BaseSummarySpecItem[],
): RawViewSnapshot {
  const rawProps = Array.isArray(data?.properties) ? data.properties : []
  const propIds: BasesPropertyId[] =
    rawProps.length > 0 ? [...rawProps] : (['file.name'] as BasesPropertyId[])
  const properties: EvaluatedProperty[] = propIds.map((id) => ({
    id,
    displayName: readDisplayName(config, id),
  }))

  const toEntry = (entry: BasesEntry): RawEvaluatedEntry => ({
    path: entry.file.path,
    values: readEntryValues(entry, propIds),
  })

  const rawAllEntries = Array.isArray(data?.data) ? data.data : []
  const entries = rawAllEntries.map(toEntry)
  const rawGroups = Array.isArray(data?.groupedData) ? data.groupedData : []

  const hasSummaryRequest = Boolean(summaries && summaries.length > 0)
  const summaryApiUnavailable =
    hasSummaryRequest &&
    (typeof data?.getSummaryValue !== 'function' || !controller)

  const candidateEntries =
    rawAllEntries.length > 0
      ? rawAllEntries
      : rawGroups.flatMap((group) =>
          Array.isArray(group.entries) ? group.entries : [],
        )
  const publicAllEntries = candidateEntries.filter(
    (entry) => !isAiPrivatePath(entry.file.path),
  )
  const viewPropertySet = new Set<string>(rawProps)
  const missingExplicitProperties =
    hasSummaryRequest && !summaryApiUnavailable && summaries
      ? findMissingExplicitProperties(
          summaries,
          viewPropertySet,
          publicAllEntries,
        )
      : new Set<string>()

  const groups: RawEvaluatedGroup[] = rawGroups.map((group) => {
    let key: string | null = null
    try {
      const hasKey =
        typeof group.hasKey === 'function' ? group.hasKey() : group.key != null
      if (hasKey && group.key != null) {
        const text = safeValueString(group.key)
        key = text.length > 0 ? text : null
      }
    } catch {
      key = null
    }
    const rawGroupEntries = Array.isArray(group.entries) ? group.entries : []
    const summary = computeSummarySet(
      data,
      config,
      controller,
      rawGroupEntries,
      summaries,
      missingExplicitProperties,
    )
    return {
      key,
      entries: rawGroupEntries.map(toEntry),
      ...(summary ? { summary } : {}),
    }
  })
  const hasGroupByHint =
    groups.length > 1 || (groups.length === 1 && groups[0].key !== null)
  const wholeSummary = computeSummarySet(
    data,
    config,
    controller,
    rawAllEntries,
    summaries,
    missingExplicitProperties,
    { keepWhenEmpty: true },
  )

  return {
    properties,
    entries,
    groups,
    hasGroupByHint,
    ...(wholeSummary ? { wholeSummary } : {}),
    ...(summaryApiUnavailable ? { summaryApiUnavailable: true } : {}),
  }
}

function renderFallbackNotice(
  containerEl: HTMLElement,
  rowCount: number,
): void {
  const notice = t('ui.basesReader.notice')
  const rows = t('ui.basesReader.rowCount', { count: rowCount })
  const withObsidianHelpers = containerEl as HTMLElement & {
    empty?: () => void
    createEl?: (
      tag: string,
      opts?: { text?: string; cls?: string },
    ) => HTMLElement
  }
  if (typeof withObsidianHelpers.empty === 'function') {
    withObsidianHelpers.empty()
  } else {
    containerEl.textContent = ''
  }
  if (typeof withObsidianHelpers.createEl === 'function') {
    withObsidianHelpers.createEl('p', { text: notice })
    withObsidianHelpers.createEl('p', { text: rows })
    return
  }
  if (
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function'
  ) {
    const p1 = document.createElement('p')
    p1.textContent = notice
    const p2 = document.createElement('p')
    p2.textContent = rows
    containerEl.appendChild(p1)
    containerEl.appendChild(p2)
    return
  }
  containerEl.textContent = `${notice}\n${rows}`
}

export class VerbexBasesReaderView extends BasesView {
  type = VERBEX_BASES_VIEW_TYPE
  private pendingRequest: PendingBasesRequest | null = null
  private boundInternal = false

  constructor(
    private readonly controller: QueryController,
    private readonly containerEl: HTMLElement,
    private readonly findPending: (
      el: HTMLElement,
    ) => PendingBasesRequest | null,
  ) {
    super(controller)
    const hit = this.findPending(containerEl)
    if (hit) {
      this.pendingRequest = hit
      this.boundInternal = true
    }
  }

  onDataUpdated(): void {
    if (!this.boundInternal) {
      const hit = this.findPending(this.containerEl)
      if (hit) {
        this.pendingRequest = hit
        this.boundInternal = true
      }
    }
    if (this.boundInternal) {
      if (!this.pendingRequest || this.pendingRequest.settled) return
      this.pendingRequest.settled = true
      this.pendingRequest.resolve(
        extractViewSnapshot(
          this.data,
          this.config,
          this.controller,
          this.pendingRequest.summaries,
        ),
      )
      return
    }
    renderFallbackNotice(this.containerEl, this.data?.data?.length ?? 0)
  }
}
