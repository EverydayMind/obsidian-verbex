import type { App, CachedMetadata, TFile } from 'obsidian'

import type { VerbexSettings } from '../../settings/schema/setting.types'
import { shouldIndexSource } from '../rag/documentSources/indexableSources'

import {
  type NameFormat,
  atLeast80,
  bucket,
  cleanObservation,
  isLiteralLink,
  usableScalar,
} from './conventionsObservations'
import { VAULT_CONVENTIONS_PATH } from './conventionsSchema'

export type Template = { path: string; pairs: Map<string, string> }

export function observationKey(rawKey: string): string | undefined {
  if (rawKey === 'position') return
  const key = cleanObservation(rawKey)
  if (key && !/^(?:tags?|alias(?:es)?|cssclass(?:es)?)$/i.test(key)) return key
}

const namePatterns: [NameFormat, RegExp][] = [
  ['YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/],
  ['YYYY-MM-DD title', /^\d{4}-\d{2}-\d{2}\s+\S/],
  ['YYYY title', /^\d{4}\s+\S/],
  ['numeric prefix', /^\d+[ ._-]+\S/],
]

export function nameFormats(basename: string): NameFormat[] {
  return namePatterns
    .filter(([, pattern]) => pattern.test(basename))
    .map(([name]) => name)
}

export function commonNameFormat(
  counts: Map<NameFormat, number>,
  noteCount: number,
) {
  return namePatterns.find(([name]) =>
    atLeast80(counts.get(name) ?? 0, noteCount),
  )?.[0]
}

export function isDocumentProjectionNote(app: App, file: TFile): boolean {
  const source = file.path.slice(0, -'.index.md'.length)
  return (
    /\.(?:hwp|hwpx|pdf)\.index\.md$/i.test(file.path) &&
    app.vault.getFileByPath(source)?.path === source
  )
}

export function isConventionSource(
  app: App,
  settings: VerbexSettings,
  file: TFile,
): boolean {
  return (
    file.path !== VAULT_CONVENTIONS_PATH &&
    shouldIndexSource(file, settings, false, app) &&
    !isDocumentProjectionNote(app, file)
  )
}

export function frontmatterLinks(
  app: App,
  settings: VerbexSettings,
  file: TFile,
  cache: CachedMetadata | null,
) {
  const links = new Map<string, Set<string>>()
  const frontmatter = cache?.frontmatter ?? {}
  for (const ref of cache?.frontmatterLinks ?? []) {
    if (ref.link.includes('{{') || ref.original?.includes('{{')) continue
    const key = Object.hasOwn(frontmatter, ref.key)
      ? ref.key
      : ref.key.split(/[.[]/, 1)[0]
    const folders = bucket(links, key, () => new Set<string>())
    const target = app.metadataCache.getFirstLinkpathDest(
      ref.link.split('#', 1)[0],
      file.path,
    )
    if (!target || !isConventionSource(app, settings, target)) continue
    const parent = target.path
      .slice(0, target.path.lastIndexOf('/') + 1)
      .replace(/\/$/, '')
    const clean = cleanObservation(parent)
    if (clean) folders.add(clean)
  }
  return links
}

function tagLabels(tags: readonly unknown[]): string[] {
  const labels = tags.flatMap((tag) =>
    typeof tag !== 'string' || tag.includes('{{') || isLiteralLink(tag)
      ? []
      : (cleanObservation(tag.trim().replace(/^#/, '')) ?? []),
  )
  return [...new Set(labels.filter(Boolean))]
}

/** The tags a note carries in its `tags` property, not in its text. */
export function propertyTagsFor(cache: CachedMetadata | null): string[] {
  const yaml: unknown = cache?.frontmatter?.tags
  if (Array.isArray(yaml)) return tagLabels(yaml)
  if (typeof yaml !== 'string' || yaml.includes('{{') || isLiteralLink(yaml))
    return []
  return tagLabels(yaml.split(/[,\s]+/))
}

export const tagsFor = (cache: CachedMetadata | null, inProperty: string[]) =>
  tagLabels([...(cache?.tags ?? []).map(({ tag }) => tag), ...inProperty])

export function collectTemplate(
  path: string,
  cache: CachedMetadata | null,
): Template | undefined {
  const clean = cleanObservation(path)
  if (!clean) return
  const pairs = new Map<string, string>()
  for (const [rawKey, value] of Object.entries(cache?.frontmatter ?? {})) {
    if (
      cache?.frontmatterLinks?.some(
        ({ key }) =>
          key === rawKey ||
          key.startsWith(rawKey + '[') ||
          key.startsWith(rawKey + '.'),
      )
    )
      continue
    const key = observationKey(rawKey)
    const scalar = usableScalar(value)
    if (key && scalar !== undefined) pairs.set(key, scalar)
  }
  return { path: clean, pairs }
}
