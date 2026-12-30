import { type App, normalizePath } from 'obsidian'

import type { ConfigFolders } from '../security/vaultPathPolicy'
import type { CheckpointRecord } from '../verbex/types'

import type { CheckpointManager } from './CheckpointManager'
import {
  classifyCheckpointEntries,
  textRestoreEntries,
} from './classifyCheckpointEntries'
import { recordedRollbackPaths, rollbackPathKey } from './rollbackPathKey'
import type {
  RollbackReport,
  RollbackSkipReason,
} from './RunCheckpointDispatcher'
import {
  type ApproveTextRollback,
  TextRollbackSkipped,
  restoreTextWithApproval,
} from './TextRollbackGuard'

export async function rollbackTextCheckpoint(
  record: CheckpointRecord,
  report: RollbackReport,
  kept: Set<string>,
  deps: {
    app: App
    text: CheckpointManager
    locked: (path: string) => boolean
    approve: ApproveTextRollback
    config?: {
      folders: () => ConfigFolders
      restored: (...paths: string[]) => void
    }
  },
): Promise<'continue' | 'stop'> {
  const skip = (path: string, reason: RollbackSkipReason) => {
    kept.add(rollbackPathKey(path))
    report.skipped.push({ path, reason })
  }
  const classified = classifyCheckpointEntries(record)
  const unconfirmed = new Set(
    classified.kind === 'tracked'
      ? classified.unconfirmed.flatMap(recordedRollbackPaths)
      : [],
  )
  unconfirmed.forEach((path) => skip(path, 'apply-unconfirmed'))
  const paths = [
    ...new Set(
      textRestoreEntries(record, 'full').flatMap(recordedRollbackPaths),
    ),
  ]
  if (!paths.length) return 'continue'
  if (paths.some((path) => kept.has(rollbackPathKey(path)))) {
    paths
      .filter((path) => !unconfirmed.has(path))
      .forEach((path) => skip(path, 'newer-change-kept'))
    return 'continue'
  }
  try {
    const unrecorded = await restoreTextWithApproval(
      deps.app,
      deps.text,
      record,
      deps.locked,
      deps.approve,
      deps.config?.folders(),
    )
    deps.config?.restored(...paths.map(normalizePath))
    report.restored.push(...paths)
    if (unrecorded.length) (report.unrecorded ??= []).push(...unrecorded)
    return 'continue'
  } catch (error) {
    if (error instanceof TextRollbackSkipped) {
      paths.forEach((path) => skip(path, error.reason))
      return 'continue'
    }
    const reason = error instanceof Error ? error.message : String(error)
    for (const path of paths) {
      kept.add(rollbackPathKey(path))
      report.failed.push({ path, reason })
    }
    return 'stop'
  }
}
