import { App, normalizePath } from 'obsidian'

import {
  type Adapter,
  type ReadResult,
  readManifest,
} from './providerCheckpointManifests'
import type { ProviderCheckpointRecord } from './ProviderCheckpointStore'

/** Settled records by folder: how their files looked and what they said. */
export type SettledManifests = Map<string, { stamp: string; text: string }>

/** Time and size of both copies; null when that cannot tell one version from another. */
async function manifestStamp(adapter: Adapter, dir: string) {
  try {
    const stats = await Promise.all(
      ['manifest.json', 'manifest.next.json'].map((name) =>
        adapter.stat(normalizePath(`${dir}/${name}`)),
      ),
    )
    if (stats.some((stat) => stat && !(stat.mtime > 0))) return null
    return stats
      .map((stat) => (stat ? `${stat.mtime}:${stat.size}` : '-'))
      .join('|')
  } catch {
    return null
  }
}

/**
 * For looking over all records. A settled one is read again only after its
 * files have changed; one that is still open is read every time.
 */
export async function readManifestOnce(
  app: App,
  dir: string,
  runId: string,
  id: string,
  before: SettledManifests | undefined,
  after: SettledManifests,
): Promise<ReadResult> {
  // Taken before the read: a change in between makes the next look read again.
  const stamp = await manifestStamp(app.vault.adapter, dir)
  const known = before?.get(dir)
  if (stamp && known?.stamp === stamp) {
    after.set(dir, known)
    return {
      kind: 'ok',
      record: JSON.parse(known.text) as ProviderCheckpointRecord,
      text: known.text,
      source: 'main',
    }
  }
  after.delete(dir)
  const result = await readManifest(app, dir, runId, id)
  if (
    stamp &&
    result.kind === 'ok' &&
    (result.record.state === 'written' || result.record.state === 'not_written')
  )
    after.set(dir, { stamp, text: JSON.stringify(result.record) })
  return result
}
