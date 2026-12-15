import type { DataAdapter } from 'obsidian'

import type { CheckpointRecord } from '../verbex/types'

async function readFile(adapter: DataAdapter, path: string) {
  try {
    if (!(await adapter.exists(path))) return null
    const record = JSON.parse(
      await adapter.read(path),
    ) as CheckpointRecord | null
    return Array.isArray(record?.entries) ? record : null
  } catch {
    return null
  }
}

export async function readTextCheckpointManifest(
  adapter: DataAdapter,
  path: string,
) {
  const main = await readFile(adapter, path)
  if (main) return { record: main, fromNext: false }
  const next = await readFile(adapter, `${path}.next`)
  if (next) return { record: next, fromNext: true }
  // Promotion can move .next to the main path between the two reads.
  const promoted = await readFile(adapter, path)
  return promoted ? { record: promoted, fromNext: false } : null
}

export async function writeTextCheckpointManifest(
  adapter: DataAdapter,
  path: string,
  record: CheckpointRecord,
  fromNext = false,
): Promise<void> {
  const next = `${path}.next`
  // A recovered .next stays readable while a corrupt main is removed and .next is promoted.
  if (fromNext) {
    if (await adapter.exists(path)) await adapter.remove(path)
    await adapter.rename(next, path)
  }
  // Readers see the old main during staging, then the complete .next until promotion.
  await adapter.write(next, JSON.stringify(record, null, 2))
  if (await adapter.exists(path)) await adapter.remove(path)
  await adapter.rename(next, path)
}
