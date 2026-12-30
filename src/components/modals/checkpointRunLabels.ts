import { Notice } from 'obsidian'

import type { RollbackReport } from '../../checkpoint/RunCheckpointDispatcher'
import { t } from '../../i18n'

export function checkpointSummary(checkpoints: number, files: number): string {
  return t('ui.checkpointRuns.summary', { p0: checkpoints, p1: files })
}

export function checkpointPaths(paths: string[]): string {
  const shown = paths.slice(0, 3)
  if (paths.length > 3)
    shown.push(t('ui.checkpointRuns.more', { p0: paths.length - 3 }))
  return shown.join(', ')
}

export function noticeRollbackResult(report: RollbackReport): void {
  const headline = t('ui.checkpointRuns.result', {
    p0: report.restored.length,
    p1: report.skipped.length,
    p2: report.failed.length,
  })
  const details = [
    ...report.skipped.map(({ path, reason }) =>
      t('ui.checkpointRuns.skippedPath', {
        p0: path,
        p1: t(`ui.checkpointRuns.reasons.${reason}`),
      }),
    ),
    ...report.failed.map(({ path, reason }) =>
      t('ui.checkpointRuns.failedPath', { p0: path, p1: reason }),
    ),
    ...(report.unrecorded ?? []).map((path) =>
      t('ui.checkpointRuns.unrecordedPath', { p0: path }),
    ),
  ]
  if (report.unreadable)
    details.push(t('ui.checkpointRuns.unreadable', { p0: report.unreadable }))
  const notice = new Notice(
    [headline, ...details].join('\n'),
    details.length ? 0 : undefined,
  )
  // A long path without spaces would run out of the notice.
  notice.messageEl?.addClass('verbex-rollback-notice')
}
