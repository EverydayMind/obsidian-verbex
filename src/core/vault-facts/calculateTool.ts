import type { ToolArgs, ToolResult } from '../tools/localToolCommon'

import { calculateBatch } from './calculateBatch'
import { expressionError } from './calculationArgumentText'

export function calculateTool(args: ToolArgs): ToolResult {
  if (
    Object.keys(args).some((key) => key !== 'expression') ||
    typeof args.expression !== 'string' ||
    !args.expression.trim()
  )
    throw new Error(expressionError())
  return { kind: 'read', text: calculateBatch(args.expression) }
}
