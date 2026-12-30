import { type App, TFile, TFolder, normalizePath } from 'obsidian'

import { diskHash } from '../provider/interop/commitDisk'

import { toArrayBuffer } from './BinaryCheckpointManager'
import type {
  ProviderCheckpointEntry,
  ProviderCheckpointRecord,
  ProviderCheckpointStore,
} from './ProviderCheckpointStore'
import { restorableProviderEntries } from './restorableCheckpoint'
import { rollbackPathKey } from './rollbackPathKey'
import type {
  RollbackReport,
  RollbackSkipReason,
} from './RunCheckpointDispatcher'

async function trash(app: App, entry: ProviderCheckpointEntry) {
  const path = normalizePath(entry.path)
  const target = app.vault.getAbstractFileByPath(path)
  if (
    entry.kind === 'file' ? target instanceof TFolder : target instanceof TFile
  )
    throw new Error(`Rollback target has the wrong type: ${entry.path}`)
  if (target instanceof TFile || target instanceof TFolder)
    await app.fileManager.trashFile(target)
  else await app.vault.adapter.trashLocal(path)
}

export async function rollbackProviderCheckpoint(
  record: ProviderCheckpointRecord,
  report: RollbackReport,
  kept: Set<string>,
  {
    app,
    provider,
    locked,
  }: {
    app: App
    provider: ProviderCheckpointStore
    locked: (path: string) => boolean
  },
): Promise<void> {
  const restored: string[] = []
  const skip = (entry: ProviderCheckpointEntry, reason: RollbackSkipReason) => {
    kept.add(rollbackPathKey(entry.path))
    entry.restore = 'skipped'
    report.skipped.push({ path: entry.path, reason })
  }
  const fail = (entry: ProviderCheckpointEntry, error: unknown) => {
    kept.add(rollbackPathKey(entry.path))
    entry.restore = 'failed'
    report.failed.push({
      path: entry.path,
      reason: error instanceof Error ? error.message : String(error),
    })
  }
  const success = (entry: ProviderCheckpointEntry) => {
    entry.restore = 'restored'
    restored.push(entry.path)
    report.restored.push(entry.path)
  }
  const save = async () => {
    try {
      await provider.save(record)
    } catch {
      if (!restored.length) return
      const saved = await provider
        .read(record.runId, record.id)
        .catch(() => null)
      for (const path of restored)
        if (
          !saved?.entries.some(
            (entry) => entry.path === path && entry.restore === 'restored',
          )
        )
          (report.unrecorded ??= []).push(path)
    }
  }
  if (record.state === 'pending' || record.state === 'unknown') {
    record.entries.forEach((entry) => skip(entry, 'unsettled'))
    return
  }
  const pending = restorableProviderEntries(record)
  if (!pending.length) return
  if (record.entries.some((entry) => locked(entry.path))) {
    pending.forEach((entry) => skip(entry, 'in-progress'))
    return
  }
  const files = pending.filter((entry) => entry.kind === 'file')
  // Verify every snapshot before touching any file.
  const snapshots = new Map<string, Uint8Array>()
  try {
    for (const entry of files)
      if (entry.existedBefore)
        snapshots.set(entry.path, await provider.snapshot(record, entry))
  } catch (error) {
    files.forEach((entry) => fail(entry, error))
    await save()
    return
  }
  let primaryKept = false
  for (const entry of files.sort(
    (a, b) => Number(b.role === 'primary') - Number(a.role === 'primary'),
  )) {
    const path = normalizePath(entry.path)
    if (kept.has(rollbackPathKey(path))) skip(entry, 'newer-change-kept')
    else if (entry.role === 'derived' && primaryKept)
      skip(entry, 'primary-skipped')
    else if (
      !entry.afterHash ||
      (await diskHash(app, path).catch(() => undefined)) !== entry.afterHash
    ) {
      if (
        !entry.existedBefore &&
        app.vault.getAbstractFileByPath(path) instanceof TFolder
      )
        fail(entry, new Error(`Rollback target is a folder: ${entry.path}`))
      else skip(entry, 'changed-after-save')
    } else if (locked(entry.path)) skip(entry, 'in-progress')
    else
      try {
        const before = snapshots.get(entry.path)
        if (before)
          await app.vault.adapter.writeBinary(path, toArrayBuffer(before))
        else await trash(app, entry)
        if ((await diskHash(app, path)) !== entry.beforeHash)
          throw new Error(`Rollback readback mismatch: ${entry.path}`)
        success(entry)
      } catch (error) {
        fail(entry, error)
      }
    if (entry.role === 'primary' && entry.restore !== 'restored')
      primaryKept = true
  }
  const restoredFiles = restored.map(rollbackPathKey)
  const folders = pending
    .filter((entry) => entry.kind === 'folder')
    .sort(
      (a, b) =>
        rollbackPathKey(b.path).split('/').length -
        rollbackPathKey(a.path).split('/').length,
    )
  for (const entry of folders) {
    const path = normalizePath(entry.path)
    const key = rollbackPathKey(path)
    if (!restoredFiles.some((file) => file.startsWith(`${key}/`))) continue
    try {
      if (!(await app.vault.adapter.exists(path))) continue
      if (kept.has(key)) {
        skip(entry, 'newer-change-kept')
        continue
      }
      const inside = await app.vault.adapter.list(path)
      if (inside.files.length || inside.folders.length) {
        skip(entry, 'folder-not-empty')
        continue
      }
      // Obsidian's non-recursive rmdir fails on Windows desktop.
      await trash(app, entry)
      if (await app.vault.adapter.exists(path))
        throw new Error(`Rollback readback mismatch: ${entry.path}`)
      success(entry)
    } catch (error) {
      fail(entry, error)
    }
  }
  await save()
}
