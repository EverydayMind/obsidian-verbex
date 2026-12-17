import type { ToolArgs } from '../tools/localToolCommon'

import type { Condition } from './noteQueryArgs'
import * as modelText from './noteQueryConditionValidationText'

export function validateConditionsWithConflict(
  where: unknown[],
  conflict: string,
) {
  try {
    validateConditions(where)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    throw new Error(
      [conflict, error.message].filter(Boolean).join('\n').slice(0, 2000),
    )
  }
  if (conflict) throw new Error(conflict)
}

export function validateConditions(where: unknown[]) {
  const problems = collectConditionProblems(where)
  if (problems.length) throw new Error(problems.join('\n').slice(0, 2000))
}

export function collectConditionProblems(where: unknown[]): string[] {
  const problems: string[] = []
  for (const [index, item] of where.entries()) {
    const label = modelText.condition(index + 1)
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      problems.push(modelText.objectError(label))
      continue
    }
    const c = item as Record<string, unknown>
    for (const key of Object.keys(c).filter(
      (k) => !['field', 'op', 'value'].includes(k),
    ))
      problems.push(modelText.unknownKey(label, key.slice(0, 64)))
    if (typeof c.field !== 'string' || !c.field.trim())
      problems.push(modelText.missingField(label))
    const ops = ['eq', 'ne', 'contains', 'gte', 'lte', 'exists', 'missing']
    if (typeof c.op !== 'string' || !ops.includes(c.op))
      problems.push(
        modelText.unknownOp(label, String(c.op).slice(0, 64), ops.join(', ')),
      )
    if (
      typeof c.op === 'string' &&
      ops.includes(c.op) &&
      !['exists', 'missing'].includes(c.op) &&
      typeof c.value !== 'string'
    )
      problems.push(modelText.valueError(label))
  }
  return problems
}

export function validateFields(
  args: ToolArgs,
  tasks: boolean,
  where: unknown[],
) {
  const reserved = [
    'file.path',
    'file.name',
    'file.folder',
    'file.top_folder',
    'file.mtime',
    'file.ctime',
    'file.size',
    'tasks.open',
    'tasks.done',
  ]
  const fields = [
    ...where.map((c) => (c as Condition).field),
    ...((args.fields ?? []) as string[]),
    ...[args.group_by, args.split_by, args.sort_by].filter(
      (v): v is string => typeof v === 'string',
    ),
  ]
  for (const field of fields) {
    const lower = field.toLowerCase()
    if (/^(file|tasks)\./.test(lower) && !reserved.includes(lower))
      throw new Error(modelText.unknownField(field, reserved.join(', ')))
    if (lower === 'text_count' && (!args.text || tasks))
      throw new Error(modelText.textCountError())
  }
}
