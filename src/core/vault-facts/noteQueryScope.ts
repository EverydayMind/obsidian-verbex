import { type TFile, getAllTags } from 'obsidian'

import { L } from '../../i18n/modelText'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import { listedFiles } from '../tools/fileListing'
import type { ToolExecutionContext } from '../tools/localToolCommon'

import { type Note, matches } from './noteQuery'
import type { QueryArgs } from './noteQueryArgs'
import { missingFieldFacts } from './noteQueryFacts'
import { fallbackNotes } from './noteQueryFrontmatterFallback'
import * as modelText from './noteQueryToolsText'

export function assertQueryActive(ctx: ToolExecutionContext) {
  if (ctx.signal?.aborted) throw new Error(modelText.aborted())
}
const over = (notes: Note[]) =>
  notes.length > 3000 ||
  notes.reduce((n, f) => n + f.stat.size, 0) > 20 * 1024 * 1024

export function queryConditionPrefix(q: QueryArgs) {
  return q.shorthand
    .map(({ op }) =>
      L({
        ko: `조건 {field, ${op}: …}를 {field, op:"${op}", value: …}로 읽었습니다.`,
        en: `Read condition {field, ${op}: …} as {field, op:"${op}", value: …}.`,
      }),
    )
    .join('\n')
}

export function noteFromFile(f: TFile, ctx: ToolExecutionContext): Note {
  const cache = ctx.app.metadataCache.getFileCache(f)
  return {
    path: f.path,
    indexed: !!cache,
    frontmatterKnown: cache ? true : undefined,
    stat: f.stat,
    frontmatter: cache?.frontmatter ?? {},
    tags: cache
      ? (getAllTags(cache) ?? []).map((t) => t.replace(/^#/, ''))
      : [],
    listItems: cache?.listItems ?? [],
    bodyOffset: cache?.frontmatterPosition?.end.offset ?? 0,
    read: () => ctx.app.vault.cachedRead(f),
  }
}

export async function collectNoteQueryScope(
  ctx: ToolExecutionContext,
  q: QueryArgs,
  tasks: boolean,
) {
  const files = listedFiles(ctx, q.folder, 'md').filter(
    (f) => (!q.path || f.path === q.path) && !isAiPrivatePath(f.path),
  )
  if (q.path && !files.length) throw new Error(modelText.notFound(q.path))
  const notes = files.map((file) => noteFromFile(file, ctx))
  const unindexed = notes.filter((note) => !note.indexed).length
  const fallback = await fallbackNotes(notes, q, tasks, over, () =>
    assertQueryActive(ctx),
  )
  const warnings = missingFieldFacts(notes, q, tasks)
  const pre = notes.filter((n) =>
    q.where
      .filter((c) => c.field.toLowerCase() !== 'text_count')
      .every((c) => matches(n, c)),
  )
  if (
    q.where.some((c) => c.field.toLowerCase() === 'text_count') &&
    (tasks || !q.text)
  )
    throw new Error(modelText.textCountError())
  const candidates = tasks
    ? pre.filter((n) => n.listItems.some((i) => i.task !== undefined))
    : pre
  if (
    (q.text ||
      (tasks && (q.group_by === 'owner' || q.due_from || q.due_before))) &&
    over(candidates)
  )
    return {
      ok: false as const,
      text: modelText.budget(
        candidates.length,
        (candidates.reduce((n, f) => n + f.stat.size, 0) / 1024 / 1024).toFixed(
          2,
        ),
      ),
    }
  return {
    ok: true as const,
    candidates,
    fallback,
    warnings,
    unindexed,
    scope: files.length,
  }
}
