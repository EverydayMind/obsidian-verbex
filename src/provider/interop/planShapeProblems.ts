import {
  type PlanProblem,
  operationProblem,
} from '../../../contracts/agentinterop/edit-plan-v1.3/validate-operations'
import { L } from '../../i18n/modelText'

import type { JsonObject, ToolDescriptor } from './protocol'

export function rejectedPlanShapeProblems(
  { effect, name, inputSchema }: ToolDescriptor,
  operations: unknown,
): string | undefined {
  if (
    effect !== 'session' ||
    (name !== 'plan_edits' && name !== 'plan_edits_at') ||
    !Array.isArray(operations)
  )
    return undefined
  const properties = inputSchema.properties as
    | Record<string, JsonObject>
    | undefined
  const max = properties?.operations?.maxItems
  return operations.length <= (typeof max === 'number' ? max : 20)
    ? planShapeProblems(operations, name === 'plan_edits_at')
    : undefined
}

function formatAcceptedBy(fields: Record<string, string[]>) {
  const modes: Record<string, string> = {
    resolve_shape: L({
      ko: 'plan_id 없는 resolve',
      en: 'resolve without plan_id',
    }),
    resume_shape: L({
      ko: 'plan_id가 있는 resolve',
      en: 'resolve with plan_id',
    }),
    apply_shape: 'apply',
  }
  const sentences: string[] = []
  for (const [field, rules] of Object.entries(fields)) {
    const names = rules.map((rule) => modes[rule])
    sentences.push(
      L({
        ko: `${field} 필드는 ${names.join('·')}가 받는다.`,
        en: `${names.join(' or ')} accepts ${field}.`,
      }),
    )
  }
  return sentences.join(' ')
}

function formatSingle(item: PlanProblem): string {
  const { path, kind, allowed, op, unknown, options } = item
  const values = (options ?? allowed).join(', ')
  const subject = op ?? ''
  const extra =
    unknown && unknown.length > 1 ? ' (' + unknown.join(', ') + ')' : ''
  const fields = L({ ko: '받는 필드', en: 'Fields' })
  const facts: Record<string, string> = {
    unknown_field: L({ ko: '받지 않는 필드', en: 'unknown field' }) + extra,
    missing_field: L({ ko: '필수 필드 누락', en: 'missing required field' }),
    unknown_op: L({ ko: '알 수 없는 연산', en: 'unknown operation' }),
    selector_shape: L({ ko: '정확히 하나', en: 'exactly one' }),
    at_least_one: L({ ko: '하나 이상', en: 'at least one' }),
    exclusive: L({
      ko: '동시에 쓸 수 없는 필드',
      en: 'mutually exclusive fields',
    }),
    duplicate: L({ ko: '중복', en: 'duplicate' }),
    field_type: L({ ko: '자료형', en: 'type' }),
    field_value: L({ ko: '허용값', en: 'allowed' }),
  }
  const listFields =
    (kind === 'unknown_field' || kind === 'missing_field') &&
    !path.endsWith('.op')
  const suggestion = (listFields ? fields : facts[kind]) + ': ' + values
  const prefix = subject
    ? subject + (kind === 'unknown_field' ? L({ ko: '에서 ', en: ' ' }) : ' ')
    : ''
  const hint = item.acceptedBy && formatAcceptedBy(item.acceptedBy)
  const base =
    path + ': ' + prefix + (listFields ? facts[kind] + '. ' : '') + suggestion
  return hint ? base + '. ' + hint : base
}

const MAX_STEPS_PER_OPERATION = 10

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function deleteDeepKeys(
  root: unknown,
  parentPath: string,
  keys: string[],
): boolean {
  let current: unknown = root
  for (const part of parentPath.match(/[^.[\]]+|\[\d+\]/g) ?? []) {
    if (part.startsWith('[')) {
      if (!Array.isArray(current)) return false
      current = current[Number(part.slice(1, -1))]
    } else {
      if (!isRecord(current)) return false
      current = current[part]
    }
  }
  if (!isRecord(current)) return false
  let removed = false
  for (const key of keys) {
    if (Object.hasOwn(current, key)) {
      Reflect.deleteProperty(current, key)
      removed = true
    }
  }
  return removed
}

function isUnderPlaceholder(
  relPath: string,
  placeholders: Set<string>,
): boolean {
  for (const key of placeholders) {
    if (
      relPath === key ||
      relPath.startsWith(key + '.') ||
      relPath.startsWith(key + '[')
    )
      return true
  }
  return false
}

function formatSummaryLine(
  index: number,
  op: string,
  unknown: string[],
  missing: string[],
  allowed: string[],
): string {
  const root = `$.operations[${index}]`
  const allowedText = allowed.join(', ')
  const unknownText = unknown.join(', ')
  const missingText = missing.join(', ')
  if (unknown.length && missing.length) {
    return L({
      ko: `${root}: ${op}에서 받지 않는 필드 (${unknownText}), 필수 필드 누락 (${missingText}). 받는 필드: ${allowedText}`,
      en: `${root}: ${op} unknown field (${unknownText}), missing required field (${missingText}). Fields: ${allowedText}`,
    })
  }
  if (unknown.length) {
    return L({
      ko: `${root}: ${op}에서 받지 않는 필드 (${unknownText}). 받는 필드: ${allowedText}`,
      en: `${root}: ${op} unknown field (${unknownText}). Fields: ${allowedText}`,
    })
  }
  return L({
    ko: `${root}: ${op} 필수 필드 누락 (${missingText}). 받는 필드: ${allowedText}`,
    en: `${root}: ${op} missing required field (${missingText}). Fields: ${allowedText}`,
  })
}

function collectOperationProblems(
  value: unknown,
  index: number,
  addressed: boolean,
): { lines: string[]; count: number } {
  const root = `$.operations[${index}]`
  const prefix = root + '.'
  const copy = structuredClone(value)
  const unknown: string[] = []
  const missing: string[] = []
  const placeholders = new Set<string>()
  const otherLines: string[] = []
  let opName: string | undefined
  let opAllowed: string[] | undefined

  for (let step = 0; step < MAX_STEPS_PER_OPERATION; step++) {
    const problem = operationProblem(copy, index, addressed)
    if (!problem) break
    const rel = problem.path.startsWith(prefix)
      ? problem.path.slice(prefix.length)
      : undefined

    if (
      problem.kind === 'unknown_field' &&
      problem.unknown?.length &&
      rel !== undefined
    ) {
      const first = problem.unknown[0]
      if (rel === first) {
        opName = problem.op
        opAllowed = problem.allowed
        unknown.push(...problem.unknown)
        if (!deleteDeepKeys(copy, '', problem.unknown)) break
        continue
      }
      if (rel.endsWith('.' + first)) {
        if (isUnderPlaceholder(rel, placeholders)) break
        const parentPath = rel.slice(0, -(first.length + 1))
        otherLines.push(formatSingle(problem))
        if (!deleteDeepKeys(copy, parentPath, problem.unknown)) break
        continue
      }
    }

    if (
      problem.kind === 'missing_field' &&
      rel !== undefined &&
      !rel.includes('.') &&
      !rel.includes('[') &&
      rel !== 'op' &&
      problem.op
    ) {
      opName = problem.op
      opAllowed = problem.allowed
      missing.push(rel)
      if (!isRecord(copy) || Object.hasOwn(copy, rel)) break
      copy[rel] = null
      placeholders.add(rel)
      continue
    }

    if (rel !== undefined && isUnderPlaceholder(rel, placeholders)) break
    otherLines.push(formatSingle(problem))
    break
  }

  const lines: string[] = []
  if ((unknown.length || missing.length) && opName && opAllowed) {
    lines.push(formatSummaryLine(index, opName, unknown, missing, opAllowed))
  }
  lines.push(...otherLines)
  const count = (unknown.length ? 1 : 0) + missing.length + otherLines.length
  return { lines, count }
}

/** Operation-shape problems of an edit-plan call, one line each; undefined when fewer than two. */
export function planShapeProblems(
  operations: unknown[],
  addressed: boolean,
): string | undefined {
  const lines: string[] = []
  let totalCount = 0
  for (const [index, operation] of operations.entries()) {
    const collected = collectOperationProblems(operation, index, addressed)
    lines.push(...collected.lines)
    totalCount += collected.count
  }
  if (totalCount < 2) return undefined
  return lines.join('\n')
}
