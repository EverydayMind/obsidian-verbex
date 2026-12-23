import type { App, TFile } from 'obsidian'

import type { LexicalDocument } from '../../../context/LexicalIndex'
import { runtimeTimers } from '../../../platform/runtime'
import { computeTermFreq } from '../bm25'

import { isTablePath, readTextSource } from './textFiles'

/** One-based, inclusive source lines. */
export type LineRange = { startLine: number; endLine: number }

const SEGMENT_CHARS = 4_000
const HEADER_CHARS = 400
/** Rows of numbers embed almost alike; more of them would crowd out notes. */
const MAX_TABLE_CHUNKS = 20
/** An unclosed quote must not swallow the rest of the file. */
const MAX_RECORD_LINES = 50

/** Table rows; a quoted cell may hold line breaks, so a row can span lines. */
export function tableRecords(lines: string[]): LineRange[] {
  const records: LineRange[] = []
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].trim()) continue
    let end = index
    let open = quoteCount(lines[index]) % 2 === 1
    while (open && end + 1 < lines.length && end - index < MAX_RECORD_LINES) {
      end++
      if (quoteCount(lines[end]) % 2 === 1) open = false
    }
    if (open) end = index
    records.push({ startLine: index + 1, endLine: end + 1 })
    index = end
  }
  return records
}

function quoteCount(line: string): number {
  return line.split('"').length - 1
}

export function rangeText(lines: string[], range: LineRange): string {
  return lines
    .slice(range.startLine - 1, range.endLine)
    .join('\n')
    .replace(/\r/g, '')
}

function groupRanges(
  lines: string[],
  ranges: LineRange[],
  size: number,
): LineRange[] {
  const groups: LineRange[] = []
  let length = 0
  for (const range of ranges) {
    const added = rangeText(lines, range).length + 1
    const last = groups.at(-1)
    if (last && length + added <= size) {
      last.endLine = range.endLine
      length += added
    } else {
      groups.push({ ...range })
      length = added
    }
  }
  return groups
}

/**
 * Column names, with the title or unit lines some exports put above them. The
 * names are the first row that is as wide as most of the rows after it.
 */
export function tableLayout(
  lines: string[],
  path: string,
): { head: LineRange[]; rows: LineRange[] } {
  const records = tableRecords(lines)
  const separator = /\.tsv$/i.test(path) ? '\t' : ','
  const widths = records.slice(0, 30).map(
    (range) =>
      rangeText(lines, range)
        .replace(/"[^"]*"/g, '')
        .split(separator).length,
  )
  const counts = new Map<number, number>()
  for (const width of widths) counts.set(width, (counts.get(width) ?? 0) + 1)
  const usual = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0]
  const at = Math.max(0, widths.indexOf(usual ?? 0))
  // One row alone has no names to speak of.
  const head = records.length > at + 1 ? at + 1 : 0
  return { head: records.slice(0, head), rows: records.slice(head) }
}

function headText(lines: string[], head: LineRange[]): string {
  return head
    .map((range) => rangeText(lines, range))
    .join('\n')
    .slice(-HEADER_CHARS)
}

/** Keyword index entries; every part of a table also counts its column names. */
export async function textFileLexicalSegments(
  app: App,
  file: TFile,
): Promise<LexicalDocument[]> {
  const source = await readTextSource(app, file).catch(() => null)
  if (!source) return []
  const lines = source.text.split('\n')
  const table = isTablePath(file.path)
  const layout = table ? tableLayout(lines, file.path) : null
  const records = layout
    ? [...layout.head, ...layout.rows]
    : lines.flatMap((line, index) =>
        line.trim() ? [{ startLine: index + 1, endLine: index + 1 }] : [],
      )
  const header = layout ? headText(lines, layout.head) : ''
  const documents: LexicalDocument[] = []
  for (const range of groupRanges(lines, records, SEGMENT_CHARS)) {
    const body = rangeText(lines, range)
    // A single line can be longer than a segment (one-line JSON, for example).
    for (let at = 0; at < body.length; at += SEGMENT_CHARS * 2) {
      if (documents.length % 8 === 0)
        await new Promise<void>((resolve) =>
          runtimeTimers.setTimeout(resolve, 0),
        )
      documents.push({
        path: `${file.path}#L${range.startLine}${at ? `.${at}` : ''}`,
        sourcePath: file.path,
        sourceKind: 'document',
        startLine: range.startLine,
        endLine: range.endLine,
        mtime: file.stat.mtime,
        title: file.basename,
        headings: [],
        tags: [],
        links: [],
        aliases: [],
        ...computeTermFreq(
          [
            file.basename,
            file.basename,
            range.startLine > 1 ? header : '',
            body.slice(at, at + SEGMENT_CHARS * 2),
          ].join('\n'),
        ),
      })
    }
  }
  return documents
}

export type TableChunk = {
  /** Exact source rows, so the stored line numbers stay true. */
  pageContent: string
  /** What the embedding model reads: numbers mean nothing without names. */
  embedText: string
  metadata: LineRange
}

export function tableEmbeddingChunks(
  path: string,
  text: string,
  chunkSize: number,
): TableChunk[] {
  const lines = text.split('\n')
  const { head, rows } = tableLayout(lines, path)
  const header = headText(lines, head)
  const size = Math.max(200, chunkSize)
  const name =
    path
      .split('/')
      .pop()
      ?.replace(/\.[^.]+$/, '') ?? path
  return groupRanges(lines, rows, size)
    .slice(0, MAX_TABLE_CHUNKS)
    .map((range) => {
      const pageContent = rangeText(lines, range).slice(0, size * 4)
      return {
        pageContent,
        embedText: `${name}\n${header}\n${pageContent}`,
        metadata: range,
      }
    })
}
