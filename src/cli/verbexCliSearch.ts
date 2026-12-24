import { type App, TFile } from 'obsidian'

import {
  type LexicalDocument,
  type LexicalIndexRepository,
  findBestHeading,
} from '../context/LexicalIndex'
import { buildSnippet } from '../context/searchSnippet'
import { shouldIndexSource } from '../core/rag/documentSources/indexableSources'
import { SourceTextReader } from '../core/rag/sourceTextReader'
import { runtimeTimers } from '../platform/runtime'
import { assertUserVaultPath } from '../security/vaultPathPolicy'
import type { VerbexSettings } from '../settings/schema/setting.types'

type Status = 'ok' | 'not_ready' | 'disabled' | 'invalid_args' | 'error'
type Format = 'text' | 'json'
type Row = {
  path: string
  title: string
  heading: string | null
  score: number
  snippet: string
}

const FLAGS = ['query', 'limit', 'folder', 'format'] as const
type SearchParams = Partial<Record<(typeof FLAGS)[number], string>>
const OUTPUT_BYTES = 64 * 1024

function visibleVaultPath(app: App, input: string): string | null {
  if (input.split(/[\\/]/).some((part) => part.startsWith('.'))) return null
  try {
    return assertUserVaultPath(app, input)
  } catch {
    return null
  }
}

function hasSearchFlags(params: object): params is SearchParams {
  return Object.entries(params).every(
    ([key, value]) =>
      key === 'vault' ||
      (FLAGS.some((flag) => flag === key) &&
        typeof value === 'string' &&
        value !== 'true' &&
        (key !== 'format' || value === 'text' || value === 'json')),
  )
}

function searchOptions(app: App, params: SearchParams) {
  const rawLimit = params.limit ?? '10'
  const limit = Number(rawLimit)
  if (/\D/.test(rawLimit) || limit < 1 || limit > 50) return null

  let folder: string | undefined
  if (params.folder !== undefined) {
    const path = visibleVaultPath(app, params.folder.trim().normalize('NFC'))
    if (!path) return null
    folder = app.vault.getFolderByPath(path)?.path
    if (!folder) return null
  }
  return { limit, folder }
}

function eligibleFile(
  app: App,
  settings: VerbexSettings,
  document: LexicalDocument,
  folder?: string,
): TFile | null {
  const path = document.sourcePath ?? document.path
  if (
    !visibleVaultPath(app, path) ||
    (folder && !path.startsWith(`${folder}/`))
  )
    return null
  const file = app.vault.getFileByPath(path)
  // shouldIndexSource also applies the current AI-private policy.
  if (
    !(file instanceof TFile) ||
    !shouldIndexSource(file, settings, false, app)
  )
    return null
  if (document.sourceKind === 'document' && file.stat.mtime !== document.mtime)
    return null
  return file
}

const singleLine = (value: string) =>
  value.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')

async function readRow(
  reader: SourceTextReader,
  document: LexicalDocument,
  file: TFile,
  score: number,
  query: string,
): Promise<Row | null> {
  const path = file.path
  const source = document.needsOcr ? null : await reader.read(path)
  if (!source && !document.needsOcr) return null
  const body = source?.text ?? ''
  const content = document.sourcePath
    ? body
        .split('\n')
        .slice((document.startLine ?? 1) - 1, document.endLine)
        .join('\n')
    : body
  const snippet = document.needsOcr
    ? 'Scanned document: body not indexed (needs OCR)'
    : buildSnippet(singleLine(content), query)
  return {
    path,
    title: document.title,
    heading:
      document.sourceKind === 'document'
        ? [...new Set(document.headings)].join(' > ') || null
        : findBestHeading(content, query),
    score,
    snippet: [...snippet].slice(0, 200).join(''),
  }
}

export async function executeCliSearch(
  params: unknown,
  app: App,
  getIndex: () => LexicalIndexRepository | undefined,
  getSettings: () => VerbexSettings,
  enabled: () => boolean,
): Promise<string> {
  let format: Format = 'text'
  let query = ''
  const output = (status: Status, rows: Row[] = []) =>
    formatOutput(format, status, query, rows)
  try {
    if (!params || typeof params !== 'object' || Array.isArray(params))
      return output('invalid_args')
    const args: Record<string, unknown> = { ...params }
    if (args.format === 'json') format = 'json'
    const rawQuery = args.query
    if (typeof rawQuery === 'string') {
      const trimmed = rawQuery.trim()
      if (
        trimmed.length <= 500 &&
        rawQuery === singleLine(rawQuery) &&
        rawQuery !== 'true'
      )
        query = trimmed
    }
    if (!enabled()) return output('disabled')
    if (!query || !hasSearchFlags(args)) return output('invalid_args')
    const options = searchOptions(app, args)
    if (!options) return output('invalid_args')
    const { limit, folder } = options
    const candidates = getIndex()?.rankReadySnapshot(query, limit * 4, folder)
    if (!candidates) return output('not_ready')

    const reader = new SourceTextReader(app)
    const rows: { document: LexicalDocument; file: TFile; row: Row }[] = []
    const currentFile = (document: LexicalDocument) =>
      eligibleFile(app, getSettings(), document, folder)
    for (const { document, score } of candidates) {
      if (!enabled()) return output('disabled')
      const file = currentFile(document)
      if (!file) continue
      const row = await readRow(reader, document, file, score, query)
      if (row && currentFile(document) === file)
        rows.push({ document, file, row })
      if (rows.length === limit) break
      await new Promise<void>((resolve) => runtimeTimers.setTimeout(resolve, 0))
    }
    if (!enabled()) return output('disabled')
    return output(
      'ok',
      rows
        .filter(({ document, file }) => currentFile(document) === file)
        .map(({ row }) => row),
    )
  } catch {
    return output(enabled() ? 'error' : 'disabled')
  }
}

function formatOutput(
  format: Format,
  status: Status,
  query: string,
  rows: Row[],
): string {
  const encoder = new TextEncoder()
  const json = format === 'json'
  const header = (count: number, truncated: boolean) =>
    json
      ? `${JSON.stringify({ status, query, count, truncated }).slice(0, -1)},"results":[`
      : `${status} count=${count}${truncated ? ' truncated=true' : ''}`
  const suffix = json ? ']}' : ''
  const lines: string[] = []
  let bytes = 0
  for (const row of rows) {
    const { path, title, heading, score, snippet } = row
    const count = lines.length + 1
    const breadcrumb = heading ? ` › ${singleLine(heading)}` : ''
    const line = json
      ? `${lines.length ? ',' : ''}${JSON.stringify(row)}`
      : `\n${count}. ${singleLine(path)} — ${singleLine(title)}${breadcrumb} (score ${score.toFixed(2)})\n   ${snippet}`
    const size = encoder.encode(line).length
    if (
      bytes +
        size +
        encoder.encode(header(count, count < rows.length) + suffix).length >
      OUTPUT_BYTES
    )
      break
    lines.push(line)
    bytes += size
  }
  return (
    header(lines.length, lines.length < rows.length) + lines.join('') + suffix
  )
}
