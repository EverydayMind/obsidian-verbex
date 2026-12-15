import type { BinaryCheckpointManager } from './BinaryCheckpointManager'
import type { CheckpointItem } from './checkpointListing'
import type { CheckpointManager } from './CheckpointManager'
import {
  checkpointEntryPaths,
  classifyCheckpointEntries,
} from './classifyCheckpointEntries'
import type { ProviderCheckpointStore } from './ProviderCheckpointStore'

export async function listCheckpointItems(
  text: CheckpointManager,
  provider: ProviderCheckpointStore,
  binary: BinaryCheckpointManager,
  runId: string,
  includeRestored: boolean,
): Promise<CheckpointItem[]> {
  const items: CheckpointItem[] = [
    ...(await text.list(runId))
      .filter((record) => includeRestored || !record.restoredAt)
      .map((record) => {
        const classified = classifyCheckpointEntries(record)
        const entries =
          classified.kind === 'legacy'
            ? classified.entries
            : [...classified.restorable, ...classified.unconfirmed]
        return {
          record,
          kind: 'text' as const,
          id: record.id,
          createdAt: record.createdAt,
          paths: entries.flatMap(checkpointEntryPaths),
        }
      }),
    ...(await provider.list(runId)).map((record) => ({
      kind: 'provider' as const,
      id: record.id,
      createdAt: record.createdAt,
      record,
    })),
    ...(await binary.list(runId)).map((record) => ({
      kind: 'binary' as const,
      id: record.id,
      createdAt: record.createdAt,
      record,
    })),
  ]
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
