import { gzipAsync, nodeBuffer } from '../platform/node/api'
import type { NodeBuffer } from '../platform/node/buffer'

type ArchiveClient = {
  dumpDataDir(compression: 'none' | 'gzip'): Promise<Blob>
}

export async function dumpCompressedArchive(
  pgClient: ArchiveClient,
  deps: { gzip: typeof gzipAsync } = { gzip: gzipAsync },
): Promise<NodeBuffer> {
  const blob = await pgClient.dumpDataDir('none')
  const buffer = nodeBuffer().from(await blob.arrayBuffer())
  try {
    return await deps.gzip(buffer, 6)
  } catch (error) {
    console.warn(
      'Verbex: gzip failed; falling back to PGlite compression.',
      error,
    )
    const fallback = await pgClient.dumpDataDir('gzip')
    return nodeBuffer().from(await fallback.arrayBuffer())
  }
}
