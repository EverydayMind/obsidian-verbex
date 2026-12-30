import type { BinaryCheckpointRecord } from './BinaryCheckpointManager'
import type { ProviderCheckpointRecord } from './ProviderCheckpointStore'

export function restorableProviderEntries(record: ProviderCheckpointRecord) {
  if (record.state === 'pending' || record.state === 'unknown') return []
  const written = record.entries.filter(
    (entry) => entry.state === 'written' && entry.restore !== 'restored',
  )
  const files = written.filter((entry) => entry.kind === 'file')
  return files.length && record.settledBy === 'commit' ? written : files
}

export function providerRollbackEntries(record: ProviderCheckpointRecord) {
  return record.state === 'pending' || record.state === 'unknown'
    ? record.entries
    : restorableProviderEntries(record)
}

export function isRestorableBinary(record: BinaryCheckpointRecord): boolean {
  return !record.restoredAt
}
