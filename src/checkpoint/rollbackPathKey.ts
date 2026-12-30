import { normalizePath } from 'obsidian'

import type { CheckpointEntry } from '../verbex/types'

export function rollbackPathKey(path: string): string {
  return normalizePath(path).toLowerCase()
}

export function recordedRollbackPaths(entry: CheckpointEntry): string[] {
  return entry.originalPath ? [entry.path, entry.originalPath] : [entry.path]
}
