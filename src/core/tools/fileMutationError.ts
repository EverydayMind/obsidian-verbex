import { type TFile, normalizePath } from 'obsidian'

import type { MissedEdit } from '../llm/missedEdits'

import { visibleVaultFiles } from './fileListing'
import { ToolExecutionContext, ToolResult } from './localToolCommon'
import { closestExistingPaths } from './pathSuggestion'

const isNote = ({ extension }: TFile) =>
  ['md', 'base'].includes(extension.toLowerCase())

export function missingMutationFile(
  tool: string,
  path: string,
  ctx: ToolExecutionContext,
  missedEdit?: MissedEdit,
): Extract<ToolResult, { kind: 'error' }> {
  const file = ctx.app.vault.getFileByPath(normalizePath(path))
  if (file?.extension && !isNote(file))
    return {
      kind: 'error',
      message: `${tool} supports only .md and .base notes; "${path}" is a .${file.extension} file and was not changed. This must be done in the Obsidian file explorer.`,
    }
  const near = closestExistingPaths(
    visibleVaultFiles(ctx.app).filter(isNote),
    normalizePath(path),
  ).map((one) => JSON.stringify(one))
  return {
    kind: 'error',
    message: `File not found: ${path}${near.length ? `. Close match(es): ${near.join(', ')}. Copy the exact path if one of these is meant.` : ''}`,
    ...(missedEdit ? { missedEdit } : {}),
  }
}
