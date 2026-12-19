import { type App, TFile } from 'obsidian'

import { isDocumentProjectionNote } from '../core/vault-conventions/conventionsNoteMetadata'
import { inScope } from '../core/vault-conventions/folderScope'

import type { NoteResultJob } from './noteResultJobs'

export type NoteChange = {
  file: TFile
  original: string
  path: string
  deleted: boolean
}
export type ResultChanges = ReadonlyMap<string, NoteChange>

export function watchNoteResult(
  app: App,
  job: NoteResultJob,
  onChange: (changes: ResultChanges, count: number) => void,
) {
  const original = new Map<string, NoteChange>()
  const files = new Map<TFile, NoteChange>()
  const vault = app.vault
  const relevant = (file: TFile, path: string) => {
    switch (job.job) {
      case 'tasks':
        return (
          /\.md$/i.test(path) &&
          inScope(path, job.folder, job.recursive) &&
          !path.split('/').some((part) => part.startsWith('.')) &&
          !isDocumentProjectionNote(app, file)
        )
      case 'compare':
        return path === job.a || path === job.b
      case 'outline':
        return path === job.path
    }
  }
  function changed(
    file: TFile,
    path: string,
    event: 'modify' | 'rename' | 'delete' | 'create',
  ) {
    const prior = files.get(file)
    if (!prior && !relevant(file, path) && !relevant(file, file.path)) return
    const change = {
      file,
      original: prior?.original ?? path,
      path: file.path,
      deleted: event === 'delete',
    }
    files.set(file, change)
    if (
      event !== 'create' &&
      (!original.has(change.original) ||
        original.get(change.original)?.file === file)
    )
      original.set(change.original, change)
    onChange(original, files.size)
  }
  const refs = [
    vault.on('modify', (file) => {
      if (file instanceof TFile) changed(file, file.path, 'modify')
    }),
    vault.on('rename', (file, oldPath) => {
      if (file instanceof TFile) changed(file, oldPath, 'rename')
    }),
    vault.on('delete', (file) => {
      if (file instanceof TFile) changed(file, file.path, 'delete')
    }),
  ]
  if (job.job === 'tasks')
    refs.push(
      vault.on('create', (file) => {
        if (file instanceof TFile) changed(file, file.path, 'create')
      }),
    )
  return () => refs.forEach((ref) => vault.offref(ref))
}

export function currentResultJob(
  job: NoteResultJob,
  changes: ResultChanges,
): NoteResultJob {
  const path = (value: string) => {
    const change = changes.get(value)
    return change && !change.deleted ? change.path : value
  }
  switch (job.job) {
    case 'tasks':
      return job
    case 'outline':
      return { ...job, path: path(job.path) }
    case 'compare':
      return { ...job, a: path(job.a), b: path(job.b) }
  }
}
