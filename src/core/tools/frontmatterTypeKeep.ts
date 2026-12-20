import { t } from '../../i18n'
import { L } from '../../i18n/modelText'
import type { ProposedChange } from '../../verbex/types'

export type FrontmatterValueKind =
  | 'number'
  | 'boolean'
  | 'text'
  | 'list'
  | 'other'

export type FrontmatterKeptEntry = {
  key: string
  raw: string
  value: number | boolean
  kind: 'number' | 'boolean'
}

export type FrontmatterChangedEntry = {
  key: string
  fromKind: FrontmatterValueKind
  toKind: FrontmatterValueKind
  value: unknown
}

export type FrontmatterTypeResolution = {
  entries: [string, unknown][]
  kept: FrontmatterKeptEntry[]
  changed: FrontmatterChangedEntry[]
}

const EXACT_DECIMAL_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
const MAX_REPORTED_KEYS = 8
const MAX_VALUE_CHARS = 40
const UNCHANGED_MESSAGE = 'update_frontmatter would not change the file.'

function hasExistingValue(
  existing: Record<string, unknown>,
  key: string,
): boolean {
  return Object.hasOwn(existing, key) && existing[key] != null
}

function valueKind(value: unknown): FrontmatterValueKind {
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'string') return 'text'
  if (Array.isArray(value)) return 'list'
  return 'other'
}

function truncateValue(text: string): string {
  return text.length > MAX_VALUE_CHARS
    ? `${text.slice(0, MAX_VALUE_CHARS - 1)}…`
    : text
}

function formatChangedValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(truncateValue(value))
  return truncateValue(JSON.stringify(value) ?? String(value))
}

export function resolveFrontmatterSet(
  existing: Record<string, unknown>,
  setEntries: readonly [string, unknown][],
): FrontmatterTypeResolution {
  const entries: [string, unknown][] = []
  const kept: FrontmatterKeptEntry[] = []
  const changed: FrontmatterChangedEntry[] = []

  for (const [key, rawValue] of setEntries) {
    if (!hasExistingValue(existing, key)) {
      entries.push([key, rawValue])
      continue
    }
    const existingValue = existing[key]
    const existingKind = valueKind(existingValue)
    let resolvedValue: unknown = rawValue

    if (typeof rawValue === 'string') {
      if (
        typeof existingValue === 'number' &&
        EXACT_DECIMAL_RE.test(rawValue) &&
        String(Number(rawValue)) === rawValue
      ) {
        const parsed = Number(rawValue)
        resolvedValue = parsed
        kept.push({ key, raw: rawValue, value: parsed, kind: 'number' })
      } else if (
        typeof existingValue === 'boolean' &&
        (rawValue === 'true' || rawValue === 'false')
      ) {
        const parsed = rawValue === 'true'
        resolvedValue = parsed
        kept.push({ key, raw: rawValue, value: parsed, kind: 'boolean' })
      }
    }

    const nextKind = valueKind(resolvedValue)
    if (nextKind !== existingKind) {
      changed.push({
        key,
        fromKind: existingKind,
        toKind: nextKind,
        value: resolvedValue,
      })
    }
    entries.push([key, resolvedValue])
  }

  return { entries, kept, changed }
}

function uiKindLabel(kind: FrontmatterValueKind): string {
  return t(`ui.frontmatterTypes.kind.${kind}`)
}

function uiTail(total: number): string {
  return total > MAX_REPORTED_KEYS
    ? t('ui.frontmatterTypes.more', { count: total - MAX_REPORTED_KEYS })
    : ''
}

function formatApprovalNotes(
  kept: readonly FrontmatterKeptEntry[],
  changed: readonly FrontmatterChangedEntry[],
): string[] {
  const notes: string[] = []
  if (kept.length > 0) {
    const items = kept
      .slice(0, MAX_REPORTED_KEYS)
      .map((entry) =>
        t('ui.frontmatterTypes.keptItem', {
          key: entry.key,
          value: truncateValue(String(entry.value)),
          kind: uiKindLabel(entry.kind),
        }),
      )
      .join(', ')
    notes.push(
      t('ui.frontmatterTypes.kept', { items, tail: uiTail(kept.length) }),
    )
  }
  if (changed.length > 0) {
    const items = changed
      .slice(0, MAX_REPORTED_KEYS)
      .map((entry) =>
        t('ui.frontmatterTypes.changedItem', {
          key: entry.key,
          from: uiKindLabel(entry.fromKind),
          to: uiKindLabel(entry.toKind),
          value: formatChangedValue(entry.value),
        }),
      )
      .join(', ')
    notes.push(
      t('ui.frontmatterTypes.changed', {
        items,
        tail: uiTail(changed.length),
      }),
    )
  }
  return notes
}

function modelKindLabel(kind: FrontmatterValueKind): string {
  return L({
    ko: {
      number: '숫자',
      boolean: '불리언',
      text: '글자',
      list: '목록',
      other: '그 밖',
    },
    en: {
      number: 'number',
      boolean: 'boolean',
      text: 'text',
      list: 'list',
      other: 'other',
    },
  })[kind]
}

function modelTail(total: number): string {
  if (total <= MAX_REPORTED_KEYS) return ''
  const count = total - MAX_REPORTED_KEYS
  return L({ ko: ` 외 ${count}개`, en: ` and ${count} more` })
}

function formatResultSummary(
  kept: readonly FrontmatterKeptEntry[],
  changed: readonly FrontmatterChangedEntry[],
): string {
  const lines: string[] = []
  if (kept.length > 0) {
    const items = kept
      .slice(0, MAX_REPORTED_KEYS)
      .map((entry) => {
        const value = truncateValue(String(entry.value))
        const kind = modelKindLabel(entry.kind)
        return L({
          ko: `${entry.key} ${value}(${kind})`,
          en: `${entry.key} ${value} (${kind})`,
        })
      })
      .join(', ')
    const tail = modelTail(kept.length)
    lines.push(
      L({
        ko: `기존 값과 같은 형으로 저장했습니다: ${items}${tail}. 보낸 값은 글자였습니다.`,
        en: `Stored with the existing value's type: ${items}${tail}; the values sent were text.`,
      }),
    )
  }
  if (changed.length > 0) {
    const items = changed
      .slice(0, MAX_REPORTED_KEYS)
      .map((entry) => {
        const from = modelKindLabel(entry.fromKind)
        const to = modelKindLabel(entry.toKind)
        const value = formatChangedValue(entry.value)
        return L({
          ko: `${entry.key} ${from} → ${to}(${value})`,
          en: `${entry.key} ${from} → ${to} (${value})`,
        })
      })
      .join(', ')
    const tail = modelTail(changed.length)
    lines.push(
      L({
        ko: `속성 형이 바뀌었습니다: ${items}${tail}.`,
        en: `Property type changed: ${items}${tail}.`,
      }),
    )
  }
  return lines.join('\n')
}

export function frontmatterTypeChangeFields(
  resolution: Pick<FrontmatterTypeResolution, 'kept' | 'changed'>,
): Pick<ProposedChange, 'approvalMode' | 'approvalNotes' | 'resultSummary'> {
  if (resolution.kept.length === 0 && resolution.changed.length === 0) return {}
  return {
    approvalMode: 'whole_change',
    approvalNotes: formatApprovalNotes(resolution.kept, resolution.changed),
    resultSummary: formatResultSummary(resolution.kept, resolution.changed),
  }
}

export function unchangedFrontmatterMessage(
  kept: readonly FrontmatterKeptEntry[],
): string {
  if (kept.length === 0) return UNCHANGED_MESSAGE
  const details = kept
    .slice(0, MAX_REPORTED_KEYS)
    .map((entry) => {
      const value = truncateValue(String(entry.value))
      const quoted = JSON.stringify(truncateValue(entry.raw))
      if (entry.kind === 'number') {
        return L({
          ko: `${entry.key}에는 이미 ${value}(숫자)가 있습니다. 보낸 글자 ${quoted}를 그 숫자로 읽었습니다.`,
          en: `${entry.key} already holds ${value} (number); the text ${quoted} was read as that number.`,
        })
      }
      return L({
        ko: `${entry.key}에는 이미 ${value}(불리언)이 있습니다. 보낸 글자 ${quoted}를 그 불리언으로 읽었습니다.`,
        en: `${entry.key} already holds ${value} (boolean); the text ${quoted} was read as that boolean.`,
      })
    })
    .join(' ')
  return `${UNCHANGED_MESSAGE} ${details}`
}
