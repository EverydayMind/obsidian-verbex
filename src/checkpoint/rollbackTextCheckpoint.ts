import type { App } from 'obsidian'

import type { ConfigFolders } from '../security/vaultPathPolicy'
import type { CheckpointRecord } from '../verbex/types'

import type { CheckpointManager } from './CheckpointManager'
import {
  checkpointEntryPaths,
  classifyCheckpointEntries,
  textRestoreEntries,
} from './classifyCheckpointEntries'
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
    kept.add(path)
    report.skipped.push({ path, reason })
  }
  const classified = classifyCheckpointEntries(record)
  const unconfirmed = new Set(
    classified.kind === 'tracked'
      ? classified.unconfirmed.flatMap(checkpointEntryPaths)
      : [],
  )
  unconfirmed.forEach((path) => skip(path, 'apply-unconfirmed'))
  const paths = [
    ...new Set(
      textRestoreEntries(record, 'full').flatMap(checkpointEntryPaths),
    ),
  ]
  if (!paths.length) return 'continue'
  if (paths.some((path) => kept.has(path))) {
    paths
      .filter((path) => !unconfirmed.has(path))
      .forEach((path) => skip(path, 'newer-change-kept'))
    return 'continue'
  }
  try {
    await restoreTextWithApproval(
      deps.app,
      deps.text,
      record,
      deps.locked,
      deps.approve,
      deps.config?.folders(),
    )
    deps.config?.restored(...paths)
    report.restored.push(...paths)
    return 'continue'
  } catch (error) {
    if (error instanceof TextRollbackSkipped) {
      paths.forEach((path) => skip(path, error.reason))
      return 'continue'
    }
    const reason = error instanceof Error ? error.message : String(error)
    for (const path of paths) {
      kept.add(path)
      report.failed.push({ path, reason })
    }
    // An older checkpoint must not write over a partially restored one.
    return 'stop'
  }
}
