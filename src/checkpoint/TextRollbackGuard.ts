import type { App } from 'obsidian'

import { diskHash } from '../provider/interop/commitDisk'
import {
  assertUserVaultPath,
  isAllowedHiddenRollbackPath,
} from '../security/vaultPathPolicy'
import type { ConfigFolders } from '../security/vaultPathPolicy'
import type { CheckpointRecord } from '../verbex/types'

import { changedAfterApply } from './changedAfterApply'
import type { CheckpointManager } from './CheckpointManager'
import {
  type TextRestoreMode,
  textRestoreEntries,
} from './classifyCheckpointEntries'

export type TextRollbackApproval = {
  runId: string
  checkpointId: string
  paths: {
    path: string
    currentHash: string | null
    restoreHash: string | null
    changedAfterApply?: boolean
  }[]
}
export type ApproveTextRollback = (
  request: TextRollbackApproval,
) => Promise<boolean>
export class TextRollbackSkipped extends Error {
  constructor(
    readonly reason:
      | 'approval-rejected'
      | 'changed-during-approval'
      | 'in-progress',
  ) {
    super(reason)
  }
}

/** Consent covers the observed disk state, including legacy entries without hashes. */
export async function restoreTextWithApproval(
  app: App,
  manager: CheckpointManager,
  record: CheckpointRecord,
  locked: (path: string) => boolean,
  approve: ApproveTextRollback,
  folders?: ConfigFolders,
  mode: TextRestoreMode = 'full',
  signal?: AbortSignal,
): Promise<void> {
  const targets = new Map<string, string | null>()
  const entries = textRestoreEntries(record, mode)
  if (!entries.length) return
  const checkedPath = (value: string) => {
    const path = assertUserVaultPath(app, value)
    const lower = path.toLowerCase()
    if (
      (lower === '.verbex' || lower.startsWith('.verbex/')) &&
      !isAllowedHiddenRollbackPath(app, path, folders)
    )
      throw new Error('Internal checkpoint path denied.')
    return path
  }
  for (const entry of entries) {
    if (
      entry.snapshotRef !== null &&
      (!/^files\/\d+\.snap$/.test(entry.snapshotRef) || !entry.beforeHash)
    )
      throw new Error('Invalid text rollback snapshot.')
    targets.set(checkedPath(entry.path), null)
  }
  for (const entry of entries) {
    const path = checkedPath(entry.originalPath ?? entry.path)
    if (entry.snapshotRef !== null) targets.set(path, entry.beforeHash)
  }
  const ensureUnlocked = () => {
    signal?.throwIfAborted()
    if ([...targets.keys()].some(locked))
      throw new TextRollbackSkipped('in-progress')
  }
  ensureUnlocked()
  // Manager validates and holds all snapshot bytes before opening approval.
  await manager.restore(
    record.runId,
    record.id,
    async (prepared) => {
      if (JSON.stringify(prepared) !== JSON.stringify(record))
        throw new Error('Checkpoint changed before rollback approval.')
      const paths: TextRollbackApproval['paths'] = []
      for (const [path, restoreHash] of targets) {
        const currentHash = await diskHash(app, path)
        const changed = changedAfterApply(entries, path, currentHash)
        paths.push({
          path,
          restoreHash,
          currentHash,
          ...(changed !== undefined ? { changedAfterApply: changed } : {}),
        })
      }
      ensureUnlocked()
      if (
        !(await approve(
          structuredClone({
            runId: record.runId,
            checkpointId: record.id,
            paths,
          }),
        ))
      )
        throw new TextRollbackSkipped('approval-rejected')
      for (const entry of paths)
        if ((await diskHash(app, entry.path)) !== entry.currentHash)
          throw new TextRollbackSkipped('changed-during-approval')
      ensureUnlocked()
    },
    mode,
    signal,
  )
  for (const [path, expected] of targets)
    if ((await diskHash(app, path)) !== expected)
      throw new Error(`Rollback readback mismatch: ${path}`)
  await manager.markRestored(record, mode)
}
