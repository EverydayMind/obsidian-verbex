import { type App, normalizePath } from 'obsidian'

import { mapWithConcurrency } from '../utils/mapWithConcurrency'

import type { CheckpointItem } from './checkpointListing'
import { RECORD_LANES } from './providerCheckpointScan'

const manifests = ['manifest.json', 'manifest.json.next', 'manifest.next.json']

/** When the id was issued; NaN for an id of another form. */
export function checkpointTime(id: string): number {
  const match =
    /^(?:cp|pcp|bcp)-(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z-/.exec(
      id,
    )
  return match
    ? Date.parse(`${match[1]}:${match[2]}:${match[3]}.${match[4]}Z`)
    : NaN
}

export async function unreadableCheckpoints(
  app: App,
  runId: string,
  items: CheckpointItem[],
  roots: Record<CheckpointItem['kind'], string>,
): Promise<number[]> {
  const adapter = app.vault.adapter
  const loaded = new Set(items.map((item) => `${item.kind}/${item.id}`))
  const unreadable = await Promise.all(
    Object.entries(roots).map(async ([kind, root]) => {
      const dir = normalizePath(`${root}/${runId}`)
      if (!(await adapter.exists(dir))) return []
      const { folders } = await adapter.list(dir)
      const checked = await mapWithConcurrency(
        folders,
        RECORD_LANES,
        async (folder) => {
          const path = normalizePath(folder)
          const id = path.slice(path.lastIndexOf('/') + 1)
          if (loaded.has(`${kind}/${id}`)) return []
          const stats = await Promise.all(
            manifests.map((name) =>
              adapter.stat(`${path}/${name}`).catch(() => null),
            ),
          )
          return stats.some((stat) => stat?.type === 'file')
            ? [checkpointTime(id)]
            : []
        },
      )
      return checked.flat()
    }),
  )
  return unreadable.flat()
}
