import { normalizePath } from 'obsidian'

import type { CheckpointEntry, CheckpointRecord } from '../verbex/types'

export function classifyCheckpointEntries(record: CheckpointRecord) {
  if (record.applyTracking !== 1)
    return { kind: 'legacy' as const, entries: record.entries }

  const restorable: CheckpointEntry[] = []
  const unconfirmed: CheckpointEntry[] = []
  const unapplied: CheckpointEntry[] = []
  for (const entry of record.entries) {
    if (entry.restoredAt !== undefined) continue
    if (entry.afterHash !== undefined) restorable.push(entry)
    else if (entry.applyStartedAt !== undefined) unconfirmed.push(entry)
    else unapplied.push(entry)
  }
  return { kind: 'tracked' as const, restorable, unconfirmed, unapplied }
}

/** A tracked record whose entries were all never applied left the vault as it was. */
export function isUntouchedRecord(record: CheckpointRecord): boolean {
  const entries = classifyCheckpointEntries(record)
  return (
    entries.kind === 'tracked' &&
    entries.restorable.length + entries.unconfirmed.length === 0 &&
    entries.unapplied.length > 0
  )
}

export type TextRestoreMode = 'full' | 'latest'

export function textRestoreEntries(
  record: CheckpointRecord,
  mode: TextRestoreMode,
): CheckpointEntry[] {
  const entries = classifyCheckpointEntries(record)
  if (entries.kind === 'tracked') return entries.restorable
  return mode === 'full'
    ? entries.entries
    : entries.entries.filter((entry) => entry.afterHash !== undefined)
}

export function checkpointEntryPaths(entry: CheckpointEntry): string[] {
  return (
    entry.originalPath ? [entry.path, entry.originalPath] : [entry.path]
  ).map(normalizePath)
}
