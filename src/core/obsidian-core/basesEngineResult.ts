import { L } from '../../i18n/modelText'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import type { RawViewSnapshot } from './basesEngineView'
import { type FilterRuleFacts, filterRuleLines } from './basesFilterRules'
import {
  type EvaluatedSummarySet,
  summaryExamplePropertyKey,
} from './basesSummaries'
import {
  groupSummaryLine,
  groupedSummariesHintLine,
  incompleteSummariesFact,
  summaryApiUnavailableFact,
  wholeViewSummaryLine,
} from './renderBaseText'

export type EvaluatedProperty = {
  id: string
  displayName: string
}

export type EvaluatedRow = {
  path: string
  values: string[]
}

export type EvaluatedGroup = {
  key: string | null
  rowIndexes: number[]
  summary?: EvaluatedSummarySet
}

export type EvaluatedView = {
  name: string
  properties: EvaluatedProperty[]
  rows: EvaluatedRow[]
  groups: EvaluatedGroup[]
  hasGroupBy: boolean
  privateExcluded: number
  limitApplied?: number
  wholeSummary?: EvaluatedSummarySet
  summaryApiUnavailable?: boolean
  /** Of a view without rows, when the caller asked for it. */
  filterRules?: FilterRuleFacts
}

export function buildEvaluatedView(
  name: string,
  snapshot: RawViewSnapshot,
  hasGroupByConfig: boolean,
  limit?: number,
): EvaluatedView {
  const hasGroupBy = hasGroupByConfig || snapshot.hasGroupByHint
  const rows: EvaluatedRow[] = []
  const groups: EvaluatedGroup[] = []
  let privateExcluded = 0
  let totalPublic = 0

  if (hasGroupBy && snapshot.groups.length > 0) {
    for (const group of snapshot.groups) {
      const publicEntries: EvaluatedRow[] = []
      for (const entry of group.entries) {
        if (isAiPrivatePath(entry.path)) {
          privateExcluded += 1
          continue
        }
        publicEntries.push(entry)
      }
      if (publicEntries.length === 0) continue
      const rowIndexes: number[] = []
      for (const entry of publicEntries) {
        totalPublic += 1
        if (limit !== undefined && rows.length >= limit) continue
        rowIndexes.push(rows.length)
        rows.push(entry)
      }
      if (
        rowIndexes.length > 0 ||
        (group.summary !== undefined && group.summary.items.length > 0)
      ) {
        groups.push({
          key: group.key,
          rowIndexes,
          ...(group.summary ? { summary: group.summary } : {}),
        })
      }
    }
  } else {
    for (const entry of snapshot.entries) {
      if (isAiPrivatePath(entry.path)) {
        privateExcluded += 1
        continue
      }
      totalPublic += 1
      if (limit !== undefined && rows.length >= limit) continue
      rows.push(entry)
    }
    if (rows.length > 0) {
      groups.push({ key: null, rowIndexes: rows.map((_, index) => index) })
    }
  }

  return {
    name,
    properties: snapshot.properties,
    rows,
    groups,
    hasGroupBy,
    privateExcluded,
    ...(limit !== undefined && totalPublic > limit
      ? { limitApplied: limit }
      : {}),
    ...(snapshot.wholeSummary ? { wholeSummary: snapshot.wholeSummary } : {}),
    ...(snapshot.summaryApiUnavailable ? { summaryApiUnavailable: true } : {}),
  }
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function renderMarkdownTable(
  headers: readonly string[],
  rows: readonly EvaluatedRow[],
): string[] {
  const lines = [
    `| ${headers.map(escapeCell).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
  ]
  for (const row of rows) {
    lines.push(`| ${row.values.map(escapeCell).join(' | ')} |`)
  }
  return lines
}

export type FormatEvaluatedViewsOptions = {
  summariesHint?: boolean
}

export type FormatEvaluatedViewOptions = FormatEvaluatedViewsOptions & {
  hintWithViewName?: boolean
}

const NUMERIC_CELL_RE = /^-?\d+(\.\d+)?$/

function numericSummaryExampleKeys(view: EvaluatedView): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (let col = 0; col < view.properties.length; col += 1) {
    const id = view.properties[col].id
    if (id.startsWith('file.')) continue
    const key = summaryExamplePropertyKey(id)
    if (!key || key.startsWith('file.') || seen.has(key)) continue
    let hasNonEmpty = false
    let allNumeric = true
    for (const row of view.rows) {
      const trimmed = (row.values[col] ?? '').trim()
      if (trimmed.length === 0) continue
      hasNonEmpty = true
      if (!NUMERIC_CELL_RE.test(trimmed)) {
        allNumeric = false
        break
      }
    }
    if (hasNonEmpty && allNumeric) {
      seen.add(key)
      result.push(key)
      if (result.length >= 2) break
    }
  }
  return result
}

export function formatEvaluatedViewMarkdown(
  view: EvaluatedView,
  options?: FormatEvaluatedViewOptions,
): string {
  const lines: string[] = [
    `### ${view.name} (${view.rows.length} ${view.rows.length === 1 ? 'entry' : 'entries'})`,
  ]
  if (view.privateExcluded > 0) {
    lines.push(
      L({
        ko: `AI 비공개 ${view.privateExcluded}행 제외`,
        en: `${view.privateExcluded} AI-private row(s) excluded`,
      }),
    )
  }
  const hasWholeSummary = Boolean(
    view.wholeSummary && view.wholeSummary.items.length > 0,
  )
  const hasGroupSummary = view.groups.some(
    (group) => group.summary && group.summary.items.length > 0,
  )
  const hasSummaryOutput = hasWholeSummary || hasGroupSummary

  if (view.rows.length === 0) {
    if (!hasSummaryOutput) {
      lines.push('')
      lines.push(
        L({
          ko: '(조건에 맞는 파일 없음 — 필터·속성 이름을 확인하세요)',
          en: '(No matching files — check filter and property names)',
        }),
        ...filterRuleLines(view.filterRules),
      )
      return lines.join('\n')
    }
    if (view.limitApplied === undefined) {
      lines.push('')
      lines.push(
        L({
          ko: '(조건에 맞는 파일 없음 — 필터·속성 이름을 확인하세요)',
          en: '(No matching files — check filter and property names)',
        }),
        ...filterRuleLines(view.filterRules),
      )
      if (hasWholeSummary && view.wholeSummary) {
        lines.push('')
        lines.push(wholeViewSummaryLine(view.wholeSummary))
      }
      return lines.join('\n')
    }
  }

  const headers = view.properties.map((prop) => prop.displayName)
  if (view.hasGroupBy && view.groups.length > 0) {
    lines.push('')
    const emptyLabel = L({ ko: '(없음)', en: '(none)' })
    view.groups.forEach((group, index) => {
      if (index > 0) lines.push('')
      const label = group.key ?? emptyLabel
      lines.push(`#### ${label} (${group.rowIndexes.length})`)
      const groupRows = group.rowIndexes.map((rowIndex) => view.rows[rowIndex])
      if (groupRows.length > 0) {
        lines.push('')
        lines.push(...renderMarkdownTable(headers, groupRows))
      }
      if (group.summary && group.summary.items.length > 0) {
        lines.push('')
        lines.push(groupSummaryLine(group.summary))
      }
    })
    if (options?.summariesHint && !hasGroupSummary) {
      const numericKeys = numericSummaryExampleKeys(view)
      if (numericKeys.length > 0) {
        lines.push('')
        lines.push(
          groupedSummariesHintLine(
            numericKeys,
            options.hintWithViewName ? view.name : undefined,
          ),
        )
      }
    }
    if (view.wholeSummary && view.wholeSummary.items.length > 0) {
      lines.push('')
      lines.push(wholeViewSummaryLine(view.wholeSummary))
    }
  } else {
    if (view.rows.length > 0) {
      lines.push('')
      lines.push(...renderMarkdownTable(headers, view.rows))
    }
    if (view.wholeSummary && view.wholeSummary.items.length > 0) {
      lines.push('')
      lines.push(wholeViewSummaryLine(view.wholeSummary))
    }
  }
  return lines.join('\n')
}

export function formatEvaluatedViewsMarkdown(
  views: readonly EvaluatedView[],
  options?: FormatEvaluatedViewsOptions,
): string {
  const viewOptions: FormatEvaluatedViewOptions | undefined =
    options?.summariesHint
      ? {
          summariesHint: true,
          hintWithViewName: views.length > 1,
        }
      : options
  return views
    .map((view) => formatEvaluatedViewMarkdown(view, viewOptions))
    .join('\n\n')
}

export function collectSummaryIssues(views: readonly EvaluatedView[]): {
  incomplete: boolean
  factLines: string[]
} {
  let apiUnavailable = false
  const failedItems: string[] = []
  const seenFailed = new Set<string>()

  const inspectSet = (set: EvaluatedSummarySet | undefined): void => {
    if (!set) return
    for (const item of set.items) {
      if (item.value.length > 0) continue
      if (item.reason === 'getSummaryValue unavailable') {
        apiUnavailable = true
        continue
      }
      const label = `${item.displayName} ${item.summaryKey} (${item.reason ?? 'empty'})`
      if (!seenFailed.has(label)) {
        seenFailed.add(label)
        failedItems.push(label)
      }
    }
  }

  for (const view of views) {
    if (view.summaryApiUnavailable) apiUnavailable = true
    for (const group of view.groups) {
      inspectSet(group.summary)
    }
    inspectSet(view.wholeSummary)
  }

  const factLines: string[] = []
  if (apiUnavailable) {
    factLines.push(summaryApiUnavailableFact())
  }
  if (failedItems.length > 0) {
    factLines.push(incompleteSummariesFact(failedItems))
  }
  return { incomplete: factLines.length > 0, factLines }
}
