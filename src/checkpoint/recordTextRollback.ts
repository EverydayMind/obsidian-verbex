import type { App } from 'obsidian'

import { diskHash } from '../provider/interop/commitDisk'
import type { CheckpointRecord } from '../verbex/types'

import type { CheckpointManager } from './CheckpointManager'
import {
  type TextRestoreMode,
  textRestoreEntries,
} from './classifyCheckpointEntries'
import { recordedRollbackPaths } from './rollbackPathKey'

export async function recordTextRollback(
  app: App,
  manager: CheckpointManager,
  record: CheckpointRecord,
  mode: TextRestoreMode,
  targets: Map<string, string | null>,
): Promise<string[]> {
  for (const [path, expected] of targets)
    if ((await diskHash(app, path)) !== expected)
      throw new Error(`Rollback readback mismatch: ${path}`)
  try {
    await manager.markRestored(record, mode)
    return []
  } catch {
    const saved = await manager.read(record.runId, record.id).catch(() => null)
    if (saved?.restoredAt) return []
    const unrecorded = textRestoreEntries(record, mode).flatMap((entry) => {
      const current = saved?.entries[record.entries.indexOf(entry)]
      if (
        current?.restoredAt &&
        current.path === entry.path &&
        current.originalPath === entry.originalPath
      )
        return []
      return recordedRollbackPaths(entry)
    })
    return [...new Set(unrecorded)]
  }
}
