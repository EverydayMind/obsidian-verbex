import { type App, normalizePath } from 'obsidian'

import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import { OBSERVATION_LIMITS } from './conventionsObservations'
import {
  type FolderCheckBrokenLink,
  type FolderCheckMissing,
  type FolderCheckVariants,
  type ReadNote,
  brokenLinks,
  missingProperties,
  spellingVariants,
} from './folderCheckFacts'
import { scopeFiles } from './folderScope'

export type {
  FolderCheckBrokenLink,
  FolderCheckMissing,
  FolderCheckVariants,
} from './folderCheckFacts'
export type FolderCheckVariantGroup = FolderCheckVariants['groups'][number]

export type FolderCheckOptions = { recursive: boolean; signal?: AbortSignal }
export type FolderCheckResult =
  | { status: 'aborted' }
  | { status: 'too_many'; folder: string; recursive: boolean; count: number }
  | {
      status: 'ok'
      folder: string
      recursive: boolean
      noteCount: number
      unread: string[]
      aiPrivateCount: number
      missing: FolderCheckMissing[] | { skipped: 'too_few_notes' }
      variants: FolderCheckVariants[]
      brokenLinks: FolderCheckBrokenLink[]
      elapsedMs: number
    }

const MIN_NOTES = 3

function folderRoot(folder: string): string {
  const root = normalizePath(folder.trim()).replace(/^\.\/|\/+$/g, '')
  return root === '.' ? '' : root
}

export function checkFolder(
  app: App,
  folder: string,
  options: FolderCheckOptions,
): FolderCheckResult {
  const started = Date.now()
  const { recursive, signal } = options
  const root = folderRoot(folder)
  if (signal?.aborted) return { status: 'aborted' }
  const files = scopeFiles(app, root, recursive)
  if (files.length > OBSERVATION_LIMITS.notes)
    return { status: 'too_many', folder: root, recursive, count: files.length }
  const notes: ReadNote[] = []
  const unread: string[] = []
  for (const file of files) {
    if (signal?.aborted) return { status: 'aborted' }
    const cache = app.metadataCache.getFileCache(file)
    if (cache)
      notes.push({ path: file.path, frontmatter: cache.frontmatter ?? {} })
    else unread.push(file.path)
  }
  const missing =
    notes.length < MIN_NOTES
      ? ({ skipped: 'too_few_notes' } as const)
      : missingProperties(notes, signal)
  const variants = spellingVariants(notes, signal)
  if (!missing || !variants || signal?.aborted) return { status: 'aborted' }
  return {
    status: 'ok',
    folder: root,
    recursive,
    noteCount: notes.length,
    unread,
    aiPrivateCount: files.filter((file) => isAiPrivatePath(file.path)).length,
    missing,
    variants,
    brokenLinks: brokenLinks(app, files),
    elapsedMs: Date.now() - started,
  }
}
