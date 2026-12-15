import { normalizePath } from 'obsidian'

import type { CheckpointEntry } from '../verbex/types'

/** What the apply was meant to do: `before` as proposed, `after` when known. */
export type ApplyExpectation = { before: string | null; after?: string | null }

const lf = (value: string | null) => value?.replace(/\r\n/g, '\n') ?? null

/**
 * Judge an entry after an apply that did not record its own result. The
 * starting state means not applied. After a successful apply the disk is ours
 * (a composer may differ from the predicted text). After a failed apply only
 * the intended result is claimed; anything else may be another person's
 * change, so it is left unconfirmed.
 */
export async function observeEntry(
  entry: CheckpointEntry,
  expected: ApplyExpectation,
  succeeded: boolean,
  readCurrent: (path: string) => Promise<string | null>,
  hash: (text: string) => Promise<string>,
): Promise<'unapplied' | 'unconfirmed' | { afterHash: string | null }> {
  const renamed =
    !!entry.originalPath &&
    normalizePath(entry.originalPath) !== normalizePath(entry.path)
  const source = await readCurrent(
    renamed && entry.originalPath ? entry.originalPath : entry.path,
  )
  if (lf(source) === lf(expected.before)) return 'unapplied'
  const observed = await readCurrent(entry.path)
  const matches =
    succeeded ||
    (expected.after !== undefined && lf(observed) === lf(expected.after))
  if (!matches) return 'unconfirmed'
  return { afterHash: observed === null ? null : await hash(observed) }
}
