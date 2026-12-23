import type { App, TFile } from 'obsidian'

import { createHash } from '../../../platform/node/api'
import type { VerbexSettings } from '../../../settings/schema/setting.types'
import { embeddingDestination } from '../embeddingDestination'
import type { SourceText } from '../sourceTextReader'

/** The index grows and is saved with the text it holds, so large logs stay out. */
export const TEXT_FILE_MAX_BYTES = 1024 * 1024

/** Files whose bytes are their text: no extractor, unlike HWP and PDF. */
export function isTextFilePath(path: string): boolean {
  return /\.(csv|tsv|txt)$/i.test(path)
}

export function isTablePath(path: string): boolean {
  return /\.(csv|tsv)$/i.test(path)
}

export function isIndexableTextFile(
  file: Pick<TFile, 'path'>,
  settings?: VerbexSettings,
  embed = false,
): boolean {
  if (settings?.verbex.search.textFiles?.enabled !== true) return false
  if (embed && !mayEmbedTextFiles(settings, settings?.embeddingModelId ?? ''))
    return false
  const size = (file as Partial<TFile>).stat?.size
  return size === undefined || size <= TEXT_FILE_MAX_BYTES
}

/** Consent belongs to the model and address that receive the text. */
export function mayEmbedTextFiles(
  settings: VerbexSettings | undefined,
  modelId: string,
): boolean {
  const options = settings?.verbex.search.textFiles
  if (options?.enabled !== true) return false
  const { local, key } = embeddingDestination(settings, modelId)
  return local || options.embedConsentTarget === key
}

function decode(bytes: Uint8Array, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Korean Excel and public data sites still save CSV files in CP949. */
export function decodeTextBytes(bytes: Uint8Array): string | null {
  const text =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? decode(bytes, 'utf-16le')
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? decode(bytes, 'utf-16be')
        : (decode(bytes, 'utf-8') ?? decode(bytes, 'euc-kr'))
  return text === null || text.includes('\0') ? null : text
}

/** The text of a CSV, TSV or TXT file, or null when its bytes are not text. */
export async function readTextFile(
  app: App,
  file: TFile,
): Promise<string | null> {
  const cached = await app.vault.cachedRead(file)
  const text = /[\uFFFD\0]/.test(cached)
    ? decodeTextBytes(new Uint8Array(await app.vault.readBinary(file)))
    : cached
  return text?.replace(/^\uFEFF/, '') ?? null
}

/** A vault file as text for reading tools and attachments. */
export async function readVaultText(app: App, file: TFile): Promise<string> {
  const text = isTextFilePath(file.path) ? await readTextFile(app, file) : null
  return text ?? app.vault.cachedRead(file)
}

/** What the indexes and the excerpts read; null for a file kept out by size. */
export async function readTextSource(
  app: App,
  file: TFile,
): Promise<SourceText | null> {
  if (file.stat.size > TEXT_FILE_MAX_BYTES) return null
  const text = await readTextFile(app, file)
  if (text === null) return null
  const revision = createHash('sha256').update(text).digest('hex')
  return { kind: 'text', text, revision }
}
