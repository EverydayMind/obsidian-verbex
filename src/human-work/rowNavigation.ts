import { type App, MarkdownView, Notice, type TFile } from 'obsidian'

import type { ResultLocation } from '../core/tools/noteResultCalculation'
import { splitLines } from '../core/tools/noteSlicing'
import { isDocumentProjectionNote } from '../core/vault-conventions/conventionsNoteMetadata'
import { t } from '../i18n'
import { openMarkdownFile } from '../utils/obsidian'

import { noteName } from './FolderCheckRows'
import type { ResultChanges } from './noteResultChanges'

export function findResultLine(
  lines: string[],
  row: ResultLocation,
): number | undefined {
  if (lines[row.line - 1] === row.raw) return row.line
  let matches = 0
  let last: number | undefined
  let contextMatches = 0
  let contextLine: number | undefined
  let previous = ''
  for (const [index, line] of lines.entries()) {
    if (line === row.raw) {
      matches++
      last = index + 1
      if (previous === row.previous) {
        contextMatches++
        contextLine = last
      }
    }
    if (line.trim()) previous = line
  }
  if (matches === 1) return last
  if (contextMatches === 1) return contextLine
}

export function rowNoteFile(
  app: App,
  path: string,
  changes: ResultChanges,
): TFile | undefined {
  const change = changes.get(path)
  if (change?.deleted) return
  const file = app.vault.getFileByPath(change?.path ?? path)
  if (
    file &&
    file.extension.toLowerCase() === 'md' &&
    (!change || change.file === file)
  )
    return file
}

export function resultNoteName(
  app: App,
  path: string,
  file: TFile | null = app.vault.getFileByPath(path),
) {
  const name = noteName(path)
  return file && isDocumentProjectionNote(app, file)
    ? t('ui.noteResult.projection', { name })
    : name
}

export async function openResultRow(
  app: App,
  path: string,
  row: ResultLocation | undefined,
  getChanges: () => ResultChanges,
  newTab: boolean,
) {
  const changes = getChanges()
  const file = rowNoteFile(app, path, changes)
  if (!file) return
  let line = row?.line
  const editor =
    row &&
    app.workspace
      .getLeavesOfType('markdown')
      .map((leaf) => leaf.view)
      .find(
        (view): view is MarkdownView =>
          view instanceof MarkdownView && view.file === file,
      )?.editor
  if (row && (editor || changes.has(path))) {
    let content: string
    try {
      content = editor?.getValue() ?? (await app.vault.cachedRead(file))
    } catch {
      if (rowNoteFile(app, path, getChanges()) === file)
        new Notice(t('ui.noteResult.unavailable'))
      return
    }
    if (rowNoteFile(app, path, getChanges()) !== file) return
    line = findResultLine(splitLines(content), row)
    if (line === undefined) new Notice(t('ui.noteResult.ambiguousLine'))
  }
  openMarkdownFile(app, file.path, line, { newTab })
}
