import type { PGlite } from '@electric-sql/pglite'
import type { DataAdapter } from 'obsidian'

type MaintenanceClient = Pick<PGlite, 'query' | 'transaction'>

const FULL_RECLAIM_MAX_BYTES = 768 * 1024 * 1024

export async function refreshStatistics(
  client: Pick<MaintenanceClient, 'transaction'>,
): Promise<void> {
  await client.transaction(async (tx) => {
    await tx.query('SET LOCAL default_statistics_target = 10')
    await tx.query('ANALYZE embeddings (id, path, mtime, model, dimension)')
  })
}

export async function reclaimSpace(
  client: MaintenanceClient,
  { full }: { full: boolean },
): Promise<void> {
  if (full) {
    const { rows } = await client.query<{ bytes: number | string }>(
      "SELECT pg_total_relation_size('embeddings') AS bytes",
    )
    if (Number(rows[0]?.bytes) <= FULL_RECLAIM_MAX_BYTES) {
      await client.query('VACUUM FULL embeddings')
      await refreshStatistics(client)
      return
    }
  }
  await client.query('VACUUM embeddings')
}

export function isSaveFailedBackup(
  fileName: string,
  dbFileName: string,
): boolean {
  const prefix = `${dbFileName}.save-failed.`
  return (
    fileName.startsWith(prefix) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.backup\.gz$/.test(
      fileName.slice(prefix.length),
    )
  )
}

export async function pruneSaveFailedBackups(
  adapter: Pick<DataAdapter, 'list' | 'remove'>,
  dbPath: string,
): Promise<void> {
  const separator = dbPath.lastIndexOf('/')
  const folder = separator === -1 ? '/' : dbPath.slice(0, separator)
  const fileName = dbPath.slice(separator + 1)
  const prefix = dbPath.slice(0, separator + 1)
  const { files } = await adapter.list(folder)
  const backups = files.filter(
    (path) =>
      path.startsWith(prefix) &&
      isSaveFailedBackup(path.slice(prefix.length), fileName),
  )
  backups.sort().pop()
  for (const path of backups) {
    try {
      await adapter.remove(path)
    } catch {
      console.warn(
        'Verbex: Could not remove an old database save-failed backup.',
      )
    }
  }
}
