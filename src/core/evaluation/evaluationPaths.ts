import type { App } from 'obsidian'

import { fileExists, isAiPrivatePath } from '../../security/aiPrivatePaths'
import { findNewFileNameIssue } from '../../security/newFileName'
import { assertUserVaultPath } from '../../security/vaultPathPolicy'

import type { Draft, Job } from './evaluationJob'

const key = (path: string) => path.normalize('NFC').toLowerCase()
function occupied(app: App, path: string) {
  return fileExists(app.vault, path) || app.vault.getFileByPath(path)
}
export async function defaultPaths(app: App, job: Job, signal: AbortSignal) {
  const used = new Set(job.drafts.map((d) => key(d.path ?? '')))
  for (const [i, draft] of job.drafts.entries()) {
    if (draft.path !== undefined) continue
    const { path, candidate } = job.input.sheets[i]
    const at = path.lastIndexOf('.')
    const stem =
      path.slice(0, at) + '_' + candidate.replace(/[\\/:*?"<>|]/g, '_')
    for (let n = 1; ; n++) {
      signal.throwIfAborted()
      const target =
        stem + (n === 1 ? '' : ' (' + String(n) + ')') + path.slice(at)
      if (
        !used.has(key(target)) &&
        !occupied(app, target) &&
        !(await app.vault.adapter.exists(target))
      ) {
        draft.path = target
        used.add(key(target))
        break
      }
    }
  }
}
export function validPaths(app: App, job: Job, drafts: Draft[]) {
  const seen = new Set(job.stamps.map((s) => key(s.path)))
  try {
    return (
      drafts.length === job.tables.length &&
      drafts.every(({ path }, i) => {
        const source = job.input.sheets[i].path
        if (
          !path ||
          assertUserVaultPath(app, path) !== path ||
          key(path).startsWith('.verbex/') ||
          seen.has(key(path)) ||
          isAiPrivatePath(path) ||
          occupied(app, path) ||
          !key(path).endsWith(key(source.slice(source.lastIndexOf('.')))) ||
          findNewFileNameIssue(path, (p) =>
            app.vault.getAbstractFileByPath?.(p),
          )
        )
          return false
        seen.add(key(path))
        return true
      })
    )
  } catch {
    return false
  }
}
