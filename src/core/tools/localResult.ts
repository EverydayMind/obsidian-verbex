import type { App } from 'obsidian'

import { reportArgumentCaps } from './localArgumentValidation'
import { checkLocalChangeNames } from './localChangeNames'
import type { ToolResult } from './localToolCommon'

export function checkLocalResult(
  app: App,
  result: ToolResult,
  call: { tool: string; args: Record<string, unknown> },
): ToolResult {
  return checkLocalChangeNames(
    app,
    reportArgumentCaps(call.tool, call.args, result),
  )
}
