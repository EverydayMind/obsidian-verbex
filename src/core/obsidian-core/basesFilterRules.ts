import { L } from '../../i18n/modelText'

/**
 * Bases shows no error for a filter it cannot read or compute: the view is just empty. A model
 * that used a function Bases does not have spent ten steps on "0 entries". When a view matches
 * nothing, each rule of its filters is computed by itself, as a temporary formula.
 */

type Rule = { rule: string; negated: boolean }
type RawObject = Record<string, unknown>
export type FilterRuleFact = Rule & {
  matches: number
  /** Files on which Bases cannot compute the rule, with its first message. */
  errors: number
  message?: string
  /** Bases cannot read the expression at all. */
  unreadable: boolean
}
export type FilterRuleFacts = {
  files: number
  rules: FilterRuleFact[]
  more: number
}

const TEMPORARY = 'verbex_rule_'
const MAX_RULES = 8
const MAX_MESSAGE = 160

const isRecord = (value: unknown): value is RawObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function leafRules(filter: unknown, negated = false): Rule[] {
  if (typeof filter === 'string')
    return filter.trim() ? [{ rule: filter.trim(), negated }] : []
  if (Array.isArray(filter))
    return filter.flatMap((item) => leafRules(item, negated))
  if (!isRecord(filter)) return []
  return Object.entries(filter).flatMap(([key, value]) =>
    leafRules(value, key === 'not' ? !negated : negated),
  )
}

/** The base whose one view tells for every file whether each rule holds there; null without rules. */
export function filterRuleBase(
  base: RawObject,
  view: RawObject,
): { rules: Rule[]; more: number; base: RawObject; view: RawObject } | null {
  const all = new Map(
    [...leafRules(base.filters), ...leafRules(view.filters)].map((rule) => [
      `${rule.negated ? 'not ' : ''}${rule.rule}`,
      rule,
    ]),
  )
  if (!all.size) return null
  const rules = [...all.values()].slice(0, MAX_RULES)
  const own = isRecord(base.formulas) ? base.formulas : {}
  // Longer than each own name that begins like it, so no own name can begin with it.
  const longest = Object.keys(own).reduce(
    (most, name) =>
      name.startsWith(TEMPORARY) ? Math.max(most, name.length) : most,
    0,
  )
  const key = TEMPORARY.padEnd(longest + 1, '_')
  // A rule that cannot be read makes its formula empty; any other gives 1, 0 or an error.
  const formulas = Object.fromEntries(
    rules.map(({ rule }, i) => [`${key}${i}`, `if(${rule}, "1", "0")`]),
  )
  const { filters: _filters, ...rest } = base
  return {
    rules,
    more: all.size - rules.length,
    base: {
      ...rest,
      formulas: { ...own, ...formulas },
    },
    view: {
      type: 'table',
      order: Object.keys(formulas).map((key) => `formula.${key}`),
    },
  }
}

/** Reads that view: the rows are the files the AI may see. */
export function filterRuleFacts(
  { rules, more }: { rules: Rule[]; more: number },
  rows: readonly { values: string[] }[],
): FilterRuleFacts | undefined {
  if (!rows.length) return undefined
  return {
    files: rows.length,
    more,
    rules: rules.map((rule, i) => {
      const values = rows.map((row) => row.values[i] ?? '')
      const failed = values.filter((value) => !/^[01]?$/.test(value))
      const matches = values.filter((v) => v === (rule.negated ? '0' : '1'))
      const message = failed[0]
        ?.replace(/^Error:\s*/, '')
        .replace(/\s+/g, ' ')
        .slice(0, MAX_MESSAGE)
      return {
        ...rule,
        matches: matches.length,
        errors: failed.length,
        ...(message ? { message } : {}),
        unreadable: values.every((value) => value === ''),
      }
    }),
  }
}

export function filterRuleLines(facts: FilterRuleFacts | undefined): string[] {
  if (!facts) return []
  const result = ({
    matches,
    errors,
    message = '',
    unreadable,
  }: FilterRuleFact): string => {
    if (unreadable)
      return L({
        ko: 'Bases가 읽지 못하는 식입니다',
        en: 'Bases cannot read this expression',
      })
    if (errors === facts.files)
      return L({ ko: `계산 오류 — ${message}`, en: `error — ${message}` })
    const count = L({ ko: `${matches}개`, en: `${matches}` })
    return errors
      ? L({
          ko: `${count}(다른 ${errors}개에서는 계산 오류 — ${message})`,
          en: `${count} (error on ${errors} others — ${message})`,
        })
      : count
  }
  return [
    L({
      ko: `필터 조건마다 따로 맞는 파일 수(파일 ${facts.files}개 가운데):`,
      en: `Files that match each filter condition by itself (of ${facts.files} files):`,
    }),
    ...facts.rules.map(
      (rule) =>
        `- ${rule.negated ? 'not ' : ''}\`${rule.rule}\`: ${result(rule)}`,
    ),
    ...(facts.more
      ? [L({ ko: `- 외 ${facts.more}개 조건`, en: `- and ${facts.more} more` })]
      : []),
  ]
}
