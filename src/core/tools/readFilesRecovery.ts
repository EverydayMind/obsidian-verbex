import { L } from '../../i18n/modelText'

import * as documentReadText from './documentReadText'
import type { ToolExecutionContext } from './localToolCommon'
import { describeMissingPaths } from './pathSuggestion'
import { readFilesRoomOmitted } from './readFilesBudget'
import { pendingApprovalSuffix } from './unreadDocumentText'

type RecoveryArgs = {
  ctx: ToolExecutionContext
  paths: string[]
  uniquePaths: string[]
  missing: string[]
  omitted: string[]
  unreadable: string[]
  unreadableDetails: string[]
  unreadStates: string[]
  roomLimited: boolean
}
export function readFilesRecovery({
  ctx,
  paths,
  uniquePaths,
  missing,
  omitted,
  unreadable,
  unreadableDetails,
  unreadStates,
  roomLimited,
}: RecoveryArgs): string[] {
  const recovery: string[] = []
  if (unreadable.length)
    recovery.push(
      documentReadText.unreadable(unreadableDetails.join(', ')) +
        pendingApprovalSuffix(ctx, unreadStates),
    )
  if (missing.length > 0) {
    recovery.push(
      documentReadText.missing(
        describeMissingPaths(
          ctx.app.vault.getFiles(),
          missing,
          paths.filter(
            (p) => ![...missing, ...omitted, ...unreadable].includes(p),
          ),
        ),
      ),
    )
  }
  if (omitted.length > 0) {
    const pathsText = omitted.join(', ')
    recovery.push(
      roomLimited
        ? readFilesRoomOmitted(pathsText)
        : documentReadText.budgetOmitted(pathsText),
    )
  }
  if (uniquePaths.length > paths.length) {
    const extra = uniquePaths.slice(paths.length)
    recovery.push(
      L({
        ko: `20개 경로 제한으로 ${extra.length}개 생략: ${extra.slice(0, 10).join(', ')}`,
        en: `${extra.length} paths omitted by the 20-path limit: ${extra.slice(0, 10).join(', ')}`,
      }),
    )
  }
  return recovery
}
