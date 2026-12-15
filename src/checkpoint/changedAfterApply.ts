import { normalizePath } from 'obsidian'

import type { CheckpointEntry } from '../verbex/types'

/**
 * Whether `path` differs from what the apply left behind, or undefined when
 * that is unknown: nothing was recorded, or a rename's destination is missing
 * so the source's state after the apply cannot be inferred.
 */
export function changedAfterApply(
  entries: CheckpointEntry[],
  path: string,
  currentHash: string | null,
): boolean | undefined {
  const target = normalizePath(path)
  const own = entries.find((entry) => normalizePath(entry.path) === target)
  if (own)
    return own.afterHash === undefined
      ? undefined
      : currentHash !== own.afterHash
  const source = entries.find(
    (entry) =>
      entry.originalPath && normalizePath(entry.originalPath) === target,
  )
  if (!source || source.afterHash == null) return undefined
  return currentHash !== null
}
