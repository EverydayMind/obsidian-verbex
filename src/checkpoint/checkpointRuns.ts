import { mapWithConcurrency } from '../utils/mapWithConcurrency'

import type { BinaryCheckpointManager } from './BinaryCheckpointManager'
import type { CheckpointItem } from './checkpointListing'
import type { CheckpointManager } from './CheckpointManager'
import { listCheckpointItems } from './listCheckpointItems'
import { RECORD_LANES } from './providerCheckpointScan'
import type { ProviderCheckpointStore } from './ProviderCheckpointStore'
import {
  isRestorableBinary,
  providerRollbackEntries,
} from './restorableCheckpoint'
import type { CheckpointListing } from './RunCheckpointDispatcher'

export type RestorableRun = {
  runId: string
  lastChangedAt: string
  checkpointCount: number
  paths: string[]
  confirmationKey: string
  unreadable?: number
}

/** Nothing was restored: the confirmed list is another by now, or work began. */
export class RollbackNotStarted extends Error {}

/** What of one run can still be restored, from all of its records. */
export function restorableRun(
  runId: string,
  items: CheckpointItem[],
  unreadable: number,
): RestorableRun | undefined {
  const remaining = items.flatMap<Omit<CheckpointListing, 'runId'>>((item) => {
    const { kind, id, createdAt } = item
    const checkpoint = { kind, id, createdAt }
    if (item.kind === 'text')
      return item.record.restoredAt ||
        (item.record.applyTracking === 1 && !item.paths.length)
        ? []
        : [{ ...checkpoint, paths: item.paths }]
    if (item.kind === 'binary')
      return isRestorableBinary(item.record)
        ? [
            {
              ...checkpoint,
              paths: item.record.entries.map((entry) => entry.path),
            },
          ]
        : []
    const entries = providerRollbackEntries(item.record)
    return entries.length
      ? [
          {
            ...checkpoint,
            state: item.record.state,
            paths: entries.map((entry) => entry.path),
          },
        ]
      : []
  })
  if (!remaining.length && !unreadable) return undefined
  return {
    runId,
    lastChangedAt: remaining[0]?.createdAt ?? '',
    checkpointCount: remaining.length,
    paths: [...new Set(remaining.flatMap((item) => item.paths))].sort(),
    ...(unreadable ? { unreadable } : {}),
    confirmationKey: JSON.stringify([
      unreadable,
      remaining.map(({ kind, id, state, paths }) => [
        kind,
        id,
        state,
        [...paths].sort(),
      ]),
    ]),
  }
}

export async function listRestorableRuns(
  deps: {
    text: CheckpointManager
    provider: ProviderCheckpointStore
    binary: BinaryCheckpointManager
    unreadable?: (runId: string, items: CheckpointItem[]) => Promise<number[]>
  },
  limit = 30,
  runId?: string,
): Promise<RestorableRun[]> {
  const { text, provider, binary } = deps
  const ids = runId
    ? [runId]
    : [
        ...new Set(
          (
            await Promise.all([
              text.listRunIds(),
              provider.listRunIds(),
              binary.listRunIds(),
            ])
          ).flat(),
        ),
      ]
  const itemsOfRuns = await mapWithConcurrency(ids, RECORD_LANES, (id) =>
    listCheckpointItems(text, provider, binary, id, Boolean(runId)),
  )
  const runs: RestorableRun[] = []
  for (const [index, id] of ids.entries()) {
    const items = itemsOfRuns[index]
    const unreadable = runId
      ? ((await deps.unreadable?.(id, items))?.length ?? 0)
      : 0
    const run = restorableRun(id, items, unreadable)
    if (run) runs.push(run)
  }
  return runs
    .sort((a, b) => b.lastChangedAt.localeCompare(a.lastChangedAt))
    .slice(0, Math.max(0, limit))
}
