import type { DataAdapter } from 'obsidian'

import { nodeFs, nodePath } from '../platform/node/api'
import { runtimeTimers } from '../platform/runtime'

type Dependencies = {
  rename?: (from: string, to: string) => Promise<void>
  sleep?: (ms: number) => Promise<void>
}

export async function writeArchiveAtomically(
  adapter: DataAdapter,
  path: string,
  data: ArrayBuffer,
  deps: Dependencies = {},
): Promise<void> {
  const desktop = adapter as DataAdapter & { getBasePath?: () => string }
  if (!desktop.getBasePath) {
    await adapter.writeBinary(path, data)
    return
  }
  const tmp = `${path}.tmp`
  const removeTmp = async () => {
    try {
      await adapter.remove(tmp)
    } catch {
      // Cleanup is best effort.
    }
  }
  try {
    await adapter.writeBinary(tmp, data)
  } catch (error) {
    await removeTmp()
    throw error
  }
  const rename =
    deps.rename ??
    ((from: string, to: string) => nodeFs().promises.rename(from, to))
  const sleep =
    deps.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => runtimeTimers.setTimeout(resolve, ms)))
  const base = desktop.getBasePath()
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await rename(nodePath().join(base, tmp), nodePath().join(base, path))
      return
    } catch {
      if (attempt < 2) await sleep(100)
    }
  }
  console.warn('Atomic database replacement failed; writing directly.')
  try {
    await adapter.writeBinary(path, data)
  } finally {
    await removeTmp()
  }
}
