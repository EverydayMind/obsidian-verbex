import { type App, normalizePath } from 'obsidian'

import { diskHash } from '../provider/interop/commitDisk'
import type { ConfigFolders } from '../security/vaultPathPolicy'

import {
  BinaryCheckpointManager,
  type BinaryCheckpointRecord,
} from './BinaryCheckpointManager'
import { checkpointListing } from './checkpointListing'
import type { CheckpointItem } from './checkpointListing'
import { CheckpointManager } from './CheckpointManager'
import {
  RollbackNotStarted,
  listRestorableRuns,
  restorableRun,
} from './checkpointRuns'
import { cleanCheckpoints } from './cleanCheckpoints'
import { listCheckpointItems } from './listCheckpointItems'
import {
  type ProviderCheckpointRecord,
  ProviderCheckpointStore,
} from './ProviderCheckpointStore'
import {
  isRestorableBinary,
  providerRollbackEntries,
} from './restorableCheckpoint'
import { restoreLatestText } from './restoreLatestText'
import { rollbackPathKey } from './rollbackPathKey'
import { rollbackProviderCheckpoint } from './rollbackProviderCheckpoint'
import { rollbackTextApproval } from './rollbackTextApproval'
import { rollbackTextCheckpoint } from './rollbackTextCheckpoint'
import type { ApproveTextRollback } from './TextRollbackGuard'
import { unreadableCheckpoints } from './unreadableCheckpoints'

export type RollbackSkipReason =
  /** A commit whose outcome was never established. Nothing is overwritten on a guess. */
  | 'approval-rejected'
  | 'changed-during-approval'
  | 'unsettled'
  | 'apply-unconfirmed'
  | 'in-progress'
  /** The file no longer holds what the commit wrote. */
  | 'changed-after-save'
  | 'primary-skipped'
  | 'newer-change-kept'
  | 'folder-not-empty'
  /** A binary checkpoint made before the host recorded what it wrote. */
  | 'legacy-no-after-hash'
export type RollbackReport = {
  runId: string
  checkpointId: string
  restored: string[]
  skipped: { path: string; reason: RollbackSkipReason }[]
  failed: { path: string; reason: string }[]
  unrecorded?: string[]
  unreadable?: number
}
export type RollbackOptions = {
  confirmed?: boolean
  /** The list the person saw; nothing is restored when it is another by now. */
  confirmationKey?: string
  /** Asked again once the list is read, right before the first write. */
  busy?: () => boolean
}

export type CheckpointListing = {
  kind: 'text' | 'provider' | 'binary'
  id: string
  runId: string
  createdAt: string
  paths: string[]
  /** Provider commits only. */
  state?: ProviderCheckpointRecord['state']
}

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Restores checkpoints newest first. Provider/binary writes require after-hash
 * agreement; legacy text requires observed-state approval. Kept paths block
 * every older checkpoint, and reports contain only verified outcomes. */
export class RunCheckpointDispatcher {
  private rollingBack = false
  private readonly startupRecovery?: Promise<unknown>
  constructor(
    private readonly app: App,
    private readonly text: CheckpointManager,
    private readonly provider: ProviderCheckpointStore,
    private readonly binary: BinaryCheckpointManager,
    /** True while a commit on this path has not settled. */
    private readonly locked: (path: string) => boolean = () => false,
    private readonly approveText: ApproveTextRollback = async () => false,
    private readonly config?: {
      folders: () => ConfigFolders
      restored: (...paths: string[]) => void
    },
    startupRecovery?: Promise<unknown>,
  ) {
    this.startupRecovery = startupRecovery?.catch(() => undefined)
  }

  private async items(
    runId: string,
    includeRestored = false,
  ): Promise<CheckpointItem[]> {
    return listCheckpointItems(
      this.text,
      this.provider,
      this.binary,
      runId,
      includeRestored,
    )
  }

  async list(runId: string): Promise<CheckpointListing[]> {
    return (await this.items(runId)).map((item) =>
      checkpointListing(item, runId),
    )
  }

  async listRestorableRuns(runId?: string) {
    if (this.startupRecovery) await this.startupRecovery
    return listRestorableRuns(
      {
        text: this.text,
        provider: this.provider,
        binary: this.binary,
        unreadable: (id, items) => this.unreadable(id, items),
      },
      30,
      runId,
    )
  }

  private async unreadable(runId: string, items: CheckpointItem[]) {
    return unreadableCheckpoints(this.app, runId, items, {
      text: this.text.root,
      provider: this.provider.root,
      binary: this.binary.root,
    })
  }

  /** The latest checkpoint is a barrier even when it cannot be restored. */
  async restoreLastChange(runId: string, signal?: AbortSignal) {
    if (this.rollingBack) throw new Error('A rollback is already in progress.')
    this.rollingBack = true
    try {
      if (this.startupRecovery) await this.startupRecovery
      const items = await this.items(runId, true)
      return await restoreLatestText(items, {
        unreadable: await this.unreadable(runId, items),
        app: this.app,
        text: this.text,
        locked: this.locked,
        approve: this.approveText,
        config: this.config,
        signal,
      })
    } finally {
      this.rollingBack = false
    }
  }

  /** Restores one checkpoint, or every checkpoint of the run newest first. */
  async rollback(
    runId: string,
    checkpointId?: string,
    options?: RollbackOptions,
  ): Promise<RollbackReport | null> {
    if (this.rollingBack) throw new Error('A rollback is already in progress.')
    this.rollingBack = true
    try {
      if (this.startupRecovery) await this.startupRecovery
      return await this.rollbackItems(runId, checkpointId, options)
    } finally {
      this.rollingBack = false
    }
  }

  private async rollbackItems(
    runId: string,
    checkpointId?: string,
    options?: RollbackOptions,
  ): Promise<RollbackReport | null> {
    const all = await this.items(runId, true)
    const unreadable = (await this.unreadable(runId, all)).length
    if (
      options?.busy?.() ||
      (options?.confirmationKey !== undefined &&
        restorableRun(runId, all, unreadable)?.confirmationKey !==
          options.confirmationKey)
    )
      throw new RollbackNotStarted()
    const remaining = all.filter(
      (item) => item.kind !== 'text' || !item.record.restoredAt,
    )
    const items = checkpointId
      ? remaining.filter((item) => item.id === checkpointId)
      : remaining
    if (!items.length && !unreadable) return null
    const report: RollbackReport = {
      runId,
      checkpointId: items[0]?.id ?? checkpointId ?? '',
      ...(unreadable ? { unreadable } : {}),
      restored: [],
      skipped: [],
      failed: [],
    }
    // A path that kept a newer change keeps it against every older checkpoint too.
    const kept = new Set<string>()
    if (checkpointId && items.length) {
      for (const item of remaining.slice(0, remaining.indexOf(items[0]))) {
        const paths =
          item.kind === 'text'
            ? item.paths
            : item.kind === 'provider'
              ? providerRollbackEntries(item.record).map((entry) => entry.path)
              : isRestorableBinary(item.record)
                ? item.record.entries.map((entry) => entry.path)
                : []
        for (const path of paths) kept.add(rollbackPathKey(path))
      }
    }
    const approve = rollbackTextApproval(
      this.approveText,
      options?.confirmed === true && !unreadable,
    )
    for (const item of items) {
      if (item.kind === 'provider')
        await rollbackProviderCheckpoint(item.record, report, kept, {
          app: this.app,
          provider: this.provider,
          locked: this.locked,
        })
      else if (item.kind === 'binary')
        await this.restoreBinary(item.record, report, kept)
      else if (
        (await rollbackTextCheckpoint(item.record, report, kept, {
          app: this.app,
          text: this.text,
          locked: this.locked,
          approve,
          config: this.config,
        })) === 'stop'
      )
        break
    }
    return report
  }

  private async restoreBinary(
    record: BinaryCheckpointRecord,
    report: RollbackReport,
    kept: Set<string>,
  ): Promise<void> {
    if (!isRestorableBinary(record)) return
    const skip = (reason: RollbackSkipReason) =>
      record.entries.forEach((entry) => {
        kept.add(rollbackPathKey(entry.path))
        report.skipped.push({ path: entry.path, reason })
      })
    if (record.entries.some((entry) => kept.has(rollbackPathKey(entry.path))))
      return skip('newer-change-kept')
    if (record.entries.some((entry) => !entry.afterHash))
      return skip('legacy-no-after-hash')
    const check = async (): Promise<RollbackSkipReason | undefined> => {
      for (const entry of record.entries)
        if (
          (await diskHash(this.app, normalizePath(entry.path)).catch(
            () => undefined,
          )) !== entry.afterHash
        )
          return 'changed-after-save'
      return record.entries.some((entry) => this.locked(entry.path))
        ? 'in-progress'
        : undefined
    }
    const early = await check()
    if (early) return skip(early)
    const late: { reason?: RollbackSkipReason } = {}
    try {
      await this.binary.restore(record.runId, record.id, async () => {
        late.reason = await check()
        if (late.reason) throw new Error(late.reason)
      })
      for (const entry of record.entries)
        if (
          (await diskHash(this.app, normalizePath(entry.path))) !==
          entry.beforeHash
        )
          throw new Error(`Rollback readback mismatch: ${entry.path}`)
    } catch (error) {
      if (late.reason) return skip(late.reason)
      record.entries.forEach((entry) => {
        kept.add(rollbackPathKey(entry.path))
        report.failed.push({ path: entry.path, reason: message(error) })
      })
      return
    }
    const paths = record.entries.map((entry) => entry.path)
    report.restored.push(...paths)
    try {
      await this.binary.markRestored(record)
    } catch {
      const saved = await this.binary
        .read(record.runId, record.id)
        .catch(() => null)
      if (!saved?.restoredAt) (report.unrecorded ??= []).push(...paths)
    }
  }

  /**
   * Retention: text checkpoints by their own policy; provider commits by age,
   * except those whose outcome is not established (they are the only record of
   * what may have been written).
   */
  async clean(
    now = Date.now(),
  ): Promise<{ removed: number; freedBytes: number }> {
    return cleanCheckpoints(this.text, this.provider, now)
  }
}
