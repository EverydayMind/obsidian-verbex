import type { App } from 'obsidian'

import * as names from '../../security/newFileName'
import { normalizeVaultPathKey } from '../../security/vaultPathPolicy'
import { toolFailed } from '../llm/toolOutcome'

import type { ToolResult } from './localToolCommon'

export function checkLocalChangeNames(
  app: App,
  result: ToolResult,
): ToolResult {
  if (result.kind !== 'change') return result
  const lookup = (path: string) => app.vault.getAbstractFileByPath(path)
  for (const path of names.newChangePaths(result.change, lookup)) {
    const issue = names.findNewFileNameIssue(path, lookup)
    if (issue) {
      const change = names.repairLocalChangeName(result.change, path, issue)
      if (change) return { kind: 'change', change }
      return {
        kind: 'outcome',
        outcome: toolFailed(names.newFileNameFailure(issue), {
          ...(path === result.change.path &&
          (result.change.op === 'create' || result.change.op === 'modify') &&
          !result.change.composite
            ? {
                retryFolder: normalizeVaultPathKey(path).replace(
                  /\/?[^/]+$/,
                  '',
                ),
              }
            : {}),
        }),
      }
    }
  }
  return result
}
