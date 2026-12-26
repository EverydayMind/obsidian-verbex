import type { App } from 'obsidian'

import { runtimeTimers } from '../../platform/runtime'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import { scopeFiles } from '../vault-conventions/folderScope'

import { taskDueDate } from './taskDueDate'
import { taskOwners } from './taskOwner'
import { taskItems } from './taskQueryResult'

export type CollectedTask = {
  path: string
  line: number
  raw: string
  mark: string
  text: string
  owner?: string
  due?: string
  previous: string
}

const TASK_LINE = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[(.)\]\s*/u

export async function collectTasks(
  app: App,
  request: {
    folder: string
    recursive: boolean
    status: 'open' | 'done' | 'all'
  },
  options: {
    signal?: AbortSignal
    onProgress?: (done: number, total: number) => void
  } = {},
) {
  if (options.signal?.aborted) return { status: 'aborted' as const }
  const files = scopeFiles(app, request.folder, request.recursive)
  if (files.length > 50000)
    return { status: 'too_many' as const, count: files.length }
  const items: CollectedTask[] = []
  const unindexed: string[] = []
  const mismatched: string[] = []
  let privateCount = 0
  let noteCount = 0
  let openCount = 0
  const customMarks = new Map<string, number>()
  let lastYield = Date.now()
  const candidates = files.map((file) => ({ path: file.path, file }))
  for (const [index, { path, file }] of candidates.entries()) {
    if (options.signal?.aborted) return { status: 'aborted' as const }
    const cache = app.metadataCache.getFileCache(file)
    if (!cache) unindexed.push(path)
    else {
      const tasks = taskItems(cache.listItems ?? [], request.status)
      if (cache.listItems?.some((item) => item.task !== undefined)) {
        const content = await app.vault
          .cachedRead(file)
          .catch((error: unknown) => {
            if (app.vault.getFileByPath(file.path) === file) throw error
            return ''
          })
        if (options.signal?.aborted) return { status: 'aborted' as const }
        const lines = content.split(/\r?\n/)
        if (
          cache.listItems?.some(
            (item) =>
              item.task !== undefined &&
              !TASK_LINE.test(lines[item.position.start.line] ?? ''),
          )
        ) {
          mismatched.push(path)
        } else if (tasks.length) {
          noteCount++
          if (isAiPrivatePath(path)) privateCount++
          let previous = ''
          let cursor = 0
          for (const task of tasks) {
            const line = task.position.start.line
            const raw = lines[line]
            const match = TASK_LINE.exec(raw)
            const mark = task.task ?? ' '
            if (mark === ' ') openCount++
            else if (mark !== 'x' && mark !== 'X')
              customMarks.set(mark, (customMarks.get(mark) ?? 0) + 1)
            while (cursor < line) {
              if (lines[cursor].trim()) previous = lines[cursor]
              cursor++
            }
            items.push({
              path,
              line,
              raw,
              mark,
              text: `${mark !== ' ' && !/^[xX]$/.test(mark) ? `[${mark}] ` : ''}${raw.slice(match?.[0].length ?? 0)}`,
              due: taskDueDate(raw),
              previous,
            })
          }
        }
      }
    }
    options.onProgress?.(index + 1, files.length)
    if (Date.now() - lastYield > 16) {
      await new Promise<void>((resolve) => runtimeTimers.setTimeout(resolve, 0))
      lastYield = Date.now()
    }
  }
  if (options.signal?.aborted) return { status: 'aborted' as const }
  const { owners } = taskOwners(items.map((item) => item.raw))
  for (const [index, item] of items.entries()) item.owner = owners[index]
  return {
    status: 'ok' as const,
    items,
    unindexed,
    mismatched,
    privateCount,
    noteCount,
    openCount,
    customMarks,
  }
}
