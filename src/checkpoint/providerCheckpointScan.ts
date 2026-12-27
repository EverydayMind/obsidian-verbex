import { App, normalizePath } from 'obsidian'

import { mapWithConcurrency } from '../utils/mapWithConcurrency'

import type { ManifestReadReason } from './providerCheckpointManifests'
import type { ProviderCheckpointRecord } from './ProviderCheckpointStore'
import { type SettledManifests, readManifestOnce } from './settledManifests'

/**
 * Records pile up with every save, and one after another they took seconds to
 * read; a slow disk answers many questions at once in the time of a few.
 */
export const RECORD_LANES = 16

/** What the last look over all records of a vault found settled. */
const settled = new WeakMap<App, SettledManifests>()

export async function scanManifests(app: App, root: string, runId?: string) {
  const adapter = app.vault.adapter
  const records: ProviderCheckpointRecord[] = []
  const unreadable: {
    runId: string
    id: string
    reason: ManifestReadReason
  }[] = []
  let complete = true
  let listingFailed = false
  const last = (path: string) => path.split('/').filter(Boolean).pop() ?? ''
  try {
    if (!(await adapter.exists(normalizePath(root))))
      return { records, unreadable, complete, listingFailed }
    const runs = runId
      ? [runId]
      : (await adapter.list(normalizePath(root))).folders.map(last)
    const listed = await mapWithConcurrency(runs, RECORD_LANES, async (run) => {
      const dir = normalizePath(`${root}/${run}`)
      try {
        return (await adapter.list(dir)).folders.map((folder) => ({
          run,
          folder,
          id: last(folder),
        }))
      } catch {
        // A folder that is not there, or no more, has no records to miss.
        return (await adapter.exists(dir).catch(() => true)) ? null : []
      }
    })
    if (listed.includes(null)) {
      complete = false
      listingFailed = true
    }
    const found = listed.flatMap((items) => items ?? [])
    const before = settled.get(app)
    const after: SettledManifests = new Map(runId ? before : undefined)
    const results = await mapWithConcurrency(found, RECORD_LANES, (item) =>
      readManifestOnce(app, item.folder, item.run, item.id, before, after),
    )
    settled.set(app, after)
    for (const [index, result] of results.entries()) {
      if (result.kind === 'ok') {
        records.push(result.record)
        continue
      }
      complete = false
      unreadable.push({
        runId: found[index].run,
        id: found[index].id,
        reason: result.kind === 'missing' ? 'read_failed' : result.reason,
      })
    }
  } catch {
    complete = false
    listingFailed = true
  }
  records.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { records, unreadable, complete, listingFailed }
}
