import type { App, TFile } from 'obsidian'

export type UnresolvedLinkRow = {
  source: string
  target: string
  count: number
}

/**
 * Broken-link rows of the given notes: one row per (source, missing target).
 * Sources keep the order of `files`; targets are sorted within a source.
 * Shared by `audit_links` and the human folder check so both show the same rows.
 */
export function unresolvedLinkRows(
  app: App,
  files: readonly TFile[],
): UnresolvedLinkRow[] {
  const unresolved = app.metadataCache.unresolvedLinks ?? {}
  return files.flatMap((f) =>
    Object.entries(unresolved[f.path] ?? {})
      .filter(([, n]) => n > 0)
      .sort(([a], [b]) => a.localeCompare(b, 'ko'))
      .map(([target, count]) => ({ source: f.path, target, count })),
  )
}
