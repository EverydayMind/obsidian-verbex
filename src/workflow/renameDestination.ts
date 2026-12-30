import { normalizePath } from 'obsidian'

import type { FileChangeOp } from '../verbex/types'

/**
 * A rename/move must not land on a file that appeared after the proposal; the
 * applier refuses it too, but refusing here keeps the checkpoint from being
 * built around someone else's file. A name that differs only in letter case is
 * refused as well: on Windows and macOS it is the same file, and removing the
 * old name after writing the new one would remove the note itself.
 */
export async function renameDestinationConflict(
  readCurrent: (path: string) => Promise<string | null>,
  entry: { op: FileChangeOp; path: string; originalPath?: string },
): Promise<string | null> {
  if ((entry.op !== 'rename' && entry.op !== 'move') || !entry.originalPath)
    return null
  const from = normalizePath(entry.originalPath)
  const to = normalizePath(entry.path)
  if (from === to) return null
  return (await readCurrent(entry.path)) === null
    ? null
    : `Conflict: "${entry.path}" already exists; not overwriting.`
}
