import type { App, TFile } from 'obsidian'

import { visibleVaultFiles } from '../tools/fileListing'

import { isDocumentProjectionNote } from './conventionsNoteMetadata'

/** The vault root ('') covers every note recursively, or only root-level notes. */
export function inScope(
  path: string,
  root: string,
  recursive: boolean,
): boolean {
  if (root && !path.startsWith(`${root}/`)) return false
  return recursive || !path.slice(root ? root.length + 1 : 0).includes('/')
}

export function scopeFiles(
  app: App,
  root: string,
  recursive: boolean,
): TFile[] {
  return visibleVaultFiles(app)
    .filter(
      (file) =>
        file.extension.toLowerCase() === 'md' &&
        inScope(file.path, root, recursive) &&
        !isDocumentProjectionNote(app, file),
    )
    .sort((a, b) => a.path.localeCompare(b.path, 'ko'))
}
