import type { App } from 'obsidian'

import type { AgentLoopResult } from '../../core/llm/agentLoop'
import { t } from '../../i18n'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import { inlineCode } from '../../utils/inlineCode'

const MIN_LINKED = 5
const MAX_NAMES = 10

function gapLine(app: App, path: string): string[] {
  const linked = new Set(
    Object.keys(app.metadataCache.resolvedLinks[path] ?? {}),
  )
  const folders = new Map<string, { basename: string; linked: boolean }[]>()
  for (const file of app.vault.getMarkdownFiles()) {
    const folder = file.parent?.path
    if (!folder || file.path === path || isAiPrivatePath(file.path)) continue
    const notes = folders.get(folder) ?? []
    notes.push({ basename: file.basename, linked: linked.has(file.path) })
    folders.set(folder, notes)
  }
  const count = (notes: { linked: boolean }[]) =>
    notes.filter((note) => note.linked).length
  const [folder, notes] = [...folders].sort(
    (a, b) => count(b[1]) - count(a[1]),
  )[0] ?? ['', []]
  const missing = notes.filter((note) => !note.linked)
  const covered = notes.length - missing.length
  if (covered < MIN_LINKED || covered * 2 < notes.length || !missing.length)
    return []
  const names = missing
    .slice(0, MAX_NAMES)
    .map((note) => inlineCode(note.basename))
    .join(', ')
  return [
    t('ui.changeLedger.folderLinkGaps', {
      p0: inlineCode(folder),
      p1: notes.length,
      p2: covered,
      p3: missing.length,
      p4: names + (missing.length > MAX_NAMES ? ', …' : ''),
    }),
  ]
}

/**
 * A written note that links most notes of one folder is meant to cover it, and
 * models report it as complete even when it is not. The user gets the count.
 */
export function folderLinkGaps(
  app: App,
  mutations: AgentLoopResult['mutations'],
): string[] {
  const written = new Set(
    mutations.flatMap(({ tool, status, target }) =>
      tool === 'write_file' && status === 'applied' && target?.endsWith('.md')
        ? [target]
        : [],
    ),
  )
  return [...written].slice(0, 3).flatMap((path) => gapLine(app, path))
}
