import type { App } from 'obsidian'

import { VERBEX_DIR } from '../../constants'
import { sha256Hex } from '../../utils/hash'

import {
  type ConventionEdit,
  type ConventionEditResult,
  applyConventionEdits,
} from './conventionsEdit'
import {
  MAX_CONVENTIONS_BYTES,
  VAULT_CONVENTIONS_PATH,
  type VaultConventions,
  conventionsByteLength,
  parseVaultConventions,
  serializeVaultConventions,
} from './conventionsSchema'
import { isFutureVersionText } from './conventionsUiLoad'
import type { VaultConventionsService } from './VaultConventionsService'

export type SaveConventionsFromUiInput = {
  app: App
  service: VaultConventionsService
  isMutationInProgress: () => boolean
  baseSha256: string | null
  baseDoc: VaultConventions | null
  edits: readonly ConventionEdit[]
}

export type SaveConventionsFromUiResult =
  | { status: 'saved'; doc: VaultConventions; sha256: string; text: string }
  | { status: 'no_changes' }
  | { status: 'busy' }
  | { status: 'external_change' }
  | { status: 'too_large' }
  | {
      status: 'validation_error'
      errors: Extract<ConventionEditResult, { ok: false }>['errors']
    }
  | { status: 'error'; reason: string }

export type BackupAndResetConventionsInput = {
  app: App
  service: VaultConventionsService
  isMutationInProgress: () => boolean
  /** SHA-256 of the file text the window opened on (never null for reset). */
  baseSha256: string | null
  now?: Date
}

export type BackupAndResetConventionsResult =
  | {
      status: 'reset'
      backupPath: string
      doc: VaultConventions
      sha256: string
      text: string
    }
  | { status: 'busy' }
  | { status: 'external_change' }
  | { status: 'unknown_version' }
  | { status: 'error'; reason: string }

function emptyConventionsDoc(): VaultConventions {
  return {
    version: 1,
    folders: [],
    properties: [],
    tags: [],
    rules: [],
  }
}

function isEmptyDoc(doc: VaultConventions): boolean {
  return (
    doc.folders.length === 0 &&
    doc.properties.length === 0 &&
    doc.tags.length === 0 &&
    doc.rules.length === 0
  )
}

function formatBackupTimestamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  )
}

async function readDiskState(
  app: App,
): Promise<{ text: string | null; sha256: string | null }> {
  const adapter = app.vault.adapter
  if (!(await adapter.exists(VAULT_CONVENTIONS_PATH))) {
    return { text: null, sha256: null }
  }
  const text = await adapter.read(VAULT_CONVENTIONS_PATH)
  return { text, sha256: await sha256Hex(text) }
}

async function ensureVerbexDir(app: App): Promise<void> {
  const adapter = app.vault.adapter
  if (!(await adapter.exists(VERBEX_DIR))) {
    await adapter.mkdir(VERBEX_DIR)
  }
}

export async function saveConventionsFromUi(
  input: SaveConventionsFromUiInput,
): Promise<SaveConventionsFromUiResult> {
  const { app, service, isMutationInProgress, baseSha256, baseDoc, edits } =
    input
  if (isMutationInProgress()) return { status: 'busy' }
  if (edits.length === 0) return { status: 'no_changes' }

  const applied = applyConventionEdits(baseDoc, edits)
  if (!applied.ok) {
    return { status: 'validation_error', errors: applied.errors }
  }

  let nextText: string
  try {
    nextText = serializeVaultConventions(applied.doc)
  } catch (error) {
    if (error instanceof RangeError) return { status: 'too_large' }
    return {
      status: 'error',
      reason: error instanceof Error ? error.message : String(error),
    }
  }
  if (conventionsByteLength(nextText) > MAX_CONVENTIONS_BYTES) {
    return { status: 'too_large' }
  }

  try {
    // Nothing may be awaited between the final compare and the write.
    await ensureVerbexDir(app)
    const disk = await readDiskState(app)
    if (disk.sha256 !== baseSha256) return { status: 'external_change' }
    if (disk.text !== null && disk.text === nextText) {
      return { status: 'no_changes' }
    }
    if (disk.text === null && isEmptyDoc(applied.doc)) {
      return { status: 'no_changes' }
    }
    if (isMutationInProgress()) return { status: 'busy' }
    await app.vault.adapter.write(VAULT_CONVENTIONS_PATH, nextText)
    const newSha256 = await sha256Hex(nextText)
    service.invalidateRegistered()
    return {
      status: 'saved',
      doc: applied.doc,
      sha256: newSha256,
      text: nextText,
    }
  } catch (error) {
    return {
      status: 'error',
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}

async function nextBackupPath(app: App, stamp: string): Promise<string> {
  const base = `${VERBEX_DIR}/vault-conventions.backup-${stamp}`
  const first = `${base}.json`
  if (!(await app.vault.adapter.exists(first))) return first
  for (let i = 1; i < 100; i++) {
    const candidate = `${base}-${i}.json`
    if (!(await app.vault.adapter.exists(candidate))) return candidate
  }
  return `${base}-${Date.now()}.json`
}

export async function backupAndResetConventionsFromUi(
  input: BackupAndResetConventionsInput,
): Promise<BackupAndResetConventionsResult> {
  const { app, service, isMutationInProgress, baseSha256 } = input
  if (isMutationInProgress()) return { status: 'busy' }

  try {
    const disk = await readDiskState(app)
    if (disk.text === null) return { status: 'external_change' }
    const parsed = parseVaultConventions(disk.text)
    if (parsed.status === 'unknown_version' || isFutureVersionText(disk.text)) {
      return { status: 'unknown_version' }
    }
    if (baseSha256 === null || disk.sha256 !== baseSha256) {
      return { status: 'external_change' }
    }
    if (isMutationInProgress()) return { status: 'busy' }

    const doc = emptyConventionsDoc()
    const nextText = serializeVaultConventions(doc)
    await ensureVerbexDir(app)
    const backupPath = await nextBackupPath(
      app,
      formatBackupTimestamp(input.now ?? new Date()),
    )
    await app.vault.adapter.write(backupPath, disk.text)
    // The file may have changed while the backup was written.
    const again = await readDiskState(app)
    if (again.sha256 !== baseSha256) return { status: 'external_change' }
    if (isMutationInProgress()) return { status: 'busy' }
    await app.vault.adapter.write(VAULT_CONVENTIONS_PATH, nextText)
    const newSha256 = await sha256Hex(nextText)
    service.invalidateRegistered()
    return {
      status: 'reset',
      backupPath,
      doc,
      sha256: newSha256,
      text: nextText,
    }
  } catch (error) {
    return {
      status: 'error',
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}
