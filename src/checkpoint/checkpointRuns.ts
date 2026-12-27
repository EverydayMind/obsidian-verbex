import { mapWithConcurrency } from '../utils/mapWithConcurrency'

import type { BinaryCheckpointManager } from './BinaryCheckpointManager'
import type { CheckpointManager } from './CheckpointManager'
import { listCheckpointItems } from './listCheckpointItems'
import { RECORD_LANES } from './providerCheckpointScan'
import type { ProviderCheckpointStore } from './ProviderCheckpointStore'
import {
  isRestorableBinary,
  isRestorableProviderEntry,
} from './restorableCheckpoint'

export type RestorableRun = {
  runId: string
  lastChangedAt: string
  checkpointCount: number
  paths: string[]
}

export async function listRestorableRuns(
  deps: {
    text: CheckpointManager
    provider: ProviderCheckpointStore
    binary: BinaryCheckpointManager
  },
  limit = 30,
): Promise<RestorableRun[]> {
  const { text, provider, binary } = deps
  const ids = [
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
  const itemsOfRuns = await mapWithConcurrency(ids, RECORD_LANES, (runId) =>
    listCheckpointItems(text, provider, binary, runId, false),
  )
  const runs: RestorableRun[] = []
  for (const [index, runId] of ids.entries()) {
    const remaining = itemsOfRuns[index].flatMap((item) => {
      if (item.kind === 'text')
        return item.record.applyTracking === 1 && !item.paths.length
          ? []
          : [{ createdAt: item.createdAt, paths: item.paths }]
      if (item.kind === 'binary')
        return isRestorableBinary(item.record)
          ? [
              {
                createdAt: item.createdAt,
                paths: item.record.entries.map((entry) => entry.path),
              },
            ]
          : []
      const entries =
        item.record.state === 'pending' || item.record.state === 'unknown'
          ? item.record.entries
          : item.record.entries.filter(isRestorableProviderEntry)
      return entries.length
        ? [
            {
              createdAt: item.createdAt,
              paths: entries.map((entry) => entry.path),
            },
          ]
        : []
    })
    if (remaining.length)
      runs.push({
        runId,
        lastChangedAt: remaining[0].createdAt,
        checkpointCount: remaining.length,
        paths: [...new Set(remaining.flatMap((item) => item.paths))].sort(),
      })
  }
  return runs
    .sort((a, b) => b.lastChangedAt.localeCompare(a.lastChangedAt))
    .slice(0, Math.max(0, limit))
}
