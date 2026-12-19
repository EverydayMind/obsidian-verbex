import type { App, TAbstractFile } from 'obsidian'

import { compareNotesForPeople } from '../core/tidy/notePairComparison'
import { type OutlineKind, articleOutline } from '../core/tools/articleOutline'
import type { NoteCalculationOptions } from '../core/tools/noteResultCalculation'
import { collectTasks } from '../core/vault-facts/taskCollection'

export type TasksJob = {
  job: 'tasks'
  folder: string
  recursive: boolean
  status: 'open' | 'done' | 'all'
  group: 'note' | 'owner' | 'due'
}
export type CompareJob = { job: 'compare'; a: string; b: string }
export type OutlineJob = { job: 'outline'; path: string; kind: OutlineKind }
export type NoteResultJob = TasksJob | CompareJob | OutlineJob

export const tasksJob = (folder: string): TasksJob => ({
  job: 'tasks',
  folder,
  recursive: true,
  status: 'open',
  group: 'note',
})
export const outlineJob = (path: string): OutlineJob => ({
  job: 'outline',
  path,
  kind: 'auto',
})
export const compareJob = (a: string, b: string): CompareJob => ({
  job: 'compare',
  a,
  b,
})
export const folderPath = (folder?: TAbstractFile | null) =>
  folder?.path === '/' ? '' : (folder?.path ?? '')

export function restoreNoteResult(state: unknown): NoteResultJob | undefined {
  if (!state || typeof state !== 'object') return
  const value = state as Record<string, unknown>
  switch (value.job) {
    case 'tasks':
      if (typeof value.folder !== 'string') return
      return {
        ...tasksJob(value.folder),
        recursive: value.recursive !== false,
        status:
          value.status === 'done' || value.status === 'all'
            ? value.status
            : 'open',
        group:
          value.group === 'owner' || value.group === 'due'
            ? value.group
            : 'note',
      }
    case 'compare':
      if (typeof value.a === 'string' && typeof value.b === 'string')
        return compareJob(value.a, value.b)
      return
    case 'outline': {
      if (typeof value.path !== 'string') return
      const kind = value.kind
      return {
        ...outlineJob(value.path),
        kind:
          kind === 'law' ||
          kind === 'articles' ||
          kind === 'english' ||
          kind === 'number' ||
          kind === 'letter'
            ? kind
            : 'auto',
      }
    }
  }
}

export async function calculateNoteResult(
  app: App,
  job: NoteResultJob,
  options: NoteCalculationOptions,
) {
  switch (job.job) {
    case 'tasks':
      return { job: job.job, value: await collectTasks(app, job, options) }
    case 'compare':
      return {
        job: job.job,
        value: await compareNotesForPeople(app, job.a, job.b, options),
      }
    case 'outline':
      return {
        job: job.job,
        value: await articleOutline(app, job.path, job.kind, options),
      }
  }
}

export type NoteResult = Awaited<ReturnType<typeof calculateNoteResult>>
export type JobResult<J extends NoteResultJob['job']> = Extract<
  NoteResult,
  { job: J }
>['value']
