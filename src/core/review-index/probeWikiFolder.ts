import { App, normalizePath } from 'obsidian'

export function probeWikiFolder(
  app: App,
  folder: string,
): { noteCount: number; hasChecklist: boolean } {
  const normalized = normalizePath(folder.trim()).replace(/\/$/, '')
  if (!normalized) return { noteCount: 0, hasChecklist: false }
  const notes = app.vault
    .getMarkdownFiles()
    .filter((file) => file.path.startsWith(`${normalized}/`))
  return {
    noteCount: notes.length,
    hasChecklist: notes.some(
      (file) => file.path === `${normalized}/_checklist.md`,
    ),
  }
}

export function wikiDecisionKey(
  runId: string,
  args: Record<string, unknown>,
): string {
  const source =
    typeof args.source_path === 'string' && args.source_path.trim()
      ? normalizePath(args.source_path.trim())
      : typeof args.source_folder === 'string'
        ? normalizePath(args.source_folder.trim()).replace(/\/$/, '')
        : ''
  return `${runId}::${source}`
}

export function decidedWikiFolderWithChecklist(
  app: App,
  decisions: Map<string, { wikiFolder: string }>,
  runId: string,
): string | null {
  const candidates = [
    ...new Set(
      [...decisions.entries()]
        .filter(([key]) => key.startsWith(`${runId}::`))
        .map(([, decision]) => decision.wikiFolder)
        .filter(Boolean),
    ),
  ].filter((folder) => probeWikiFolder(app, folder).hasChecklist)
  return candidates.length === 1 ? candidates[0] : null
}
