import { formatProblems } from '../argumentProblems'
import type { ToolArgs } from '../tools/localToolCommon'

import { QUERY_ARGS } from './noteQueryArgNames'
import * as text from './noteQueryArgsText'
import {
  collectConditionProblems,
  validateFields,
} from './noteQueryConditionValidation'
import {
  nonNumericField,
  numericSplitConflict,
} from './noteQueryNumericArgsText'
import { normalizeShorthand } from './noteQueryShorthand'

export function validateQueryArguments(args: ToolArgs): void {
  const problems: string[] = []
  const unknown = Object.keys(args).filter((key) => !QUERY_ARGS.includes(key))
  for (const [index, key] of unknown.entries())
    problems.push(
      text.unknownArgument(
        key.slice(0, 64),
        index === 0 ? QUERY_ARGS.join(', ') : '',
      ),
    )
  for (const key of [
    'folder',
    'path',
    'text',
    'group_by',
    'split_by',
    'numeric_field',
    'group_date',
    'sort_by',
    'order',
    'status',
  ]) {
    if (
      args[key] !== undefined &&
      (typeof args[key] !== 'string' || !args[key].trim())
    )
      problems.push(text.stringError(key))
  }
  if (typeof args.text === 'string' && args.text.length > 200)
    problems.push(text.textError())
  if (args.folder && args.path) problems.push(text.pathConflict())
  if (args.numeric_field !== undefined && args.split_by !== undefined)
    problems.push(numericSplitConflict())
  if (
    typeof args.numeric_field === 'string' &&
    [
      'file.path',
      'file.name',
      'file.folder',
      'file.top_folder',
      'file.mtime',
      'file.ctime',
      'tag',
    ].includes(args.numeric_field.toLowerCase())
  )
    problems.push(nonNumericField(args.numeric_field.slice(0, 64)))
  if (args.split_by !== undefined && !args.group_by)
    problems.push(text.splitByRequiresGroupBy())
  for (const [key, values] of Object.entries({
    group_date: ['year', 'month', 'day'],
    order: ['asc', 'desc'],
    status: ['open', 'done', 'all'],
  }))
    if (args[key] !== undefined && !values.includes(args[key] as string))
      problems.push(text.allowedValues(key, values.join(', ')))
  const validWhere =
    args.where === undefined ||
    (Array.isArray(args.where) && args.where.length <= 8)
  if (!validWhere) problems.push(text.whereError())
  const where = Array.isArray(args.where)
    ? normalizeShorthand(args.where).where
    : []
  if (Array.isArray(args.where))
    problems.push(...collectConditionProblems(where))
  const validFields =
    args.fields === undefined ||
    (Array.isArray(args.fields) &&
      args.fields.length <= 6 &&
      args.fields.every((v) => typeof v === 'string' && v.trim()))
  if (!validFields) problems.push(text.fieldsError())
  for (const key of ['limit', 'offset']) {
    const value = args[key]
    if (
      value !== undefined &&
      (typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < (key === 'limit' ? 1 : 0) ||
        (key === 'limit' && value > 200))
    )
      problems.push(
        text.rangeError(
          key,
          key === 'limit' ? '1~200' : `0~${Number.MAX_SAFE_INTEGER}`,
        ),
      )
  }
  const fieldValues = [
    ...where
      .filter(
        (c): c is { field: string } =>
          !!c &&
          typeof c === 'object' &&
          typeof (c as { field?: unknown }).field === 'string' &&
          !!(c as { field: string }).field.trim(),
      )
      .map((c) => c.field),
    ...(validFields ? ((args.fields ?? []) as string[]) : []),
    ...[args.group_by, args.split_by, args.sort_by, args.numeric_field].filter(
      (v): v is string => typeof v === 'string',
    ),
  ]
  for (const field of fieldValues) {
    try {
      validateFields({ text: args.text, fields: [field] }, false, [])
    } catch (error) {
      if (!(error instanceof Error)) throw error
      problems.push(error.message.replaceAll(field, field.slice(0, 64)))
    }
  }
  if (problems.length) throw new Error(formatProblems(problems))
}
