import {
  type App,
  type CachedMetadata,
  type TFile,
  getLinkpath,
} from 'obsidian'

import { unresolvedLinkRows } from '../vault-facts/unresolvedLinkRows'

import { observationKey } from './conventionsNoteMetadata'
import {
  atLeast80,
  bucket,
  increment,
  isLiteralLink,
  variantKey,
} from './conventionsObservations'

export type ReadNote = { path: string; frontmatter: Record<string, unknown> }
export type FolderCheckMissing = {
  key: string
  presentCount: number
  missingPaths: string[]
}
export type FolderCheckVariants = {
  key: string
  groups: { spellings: { value: string; paths: string[] }[] }[]
}
export type FolderCheckBrokenLink = {
  source: string
  target: string
  count: number
  line?: number
}

const byKo = (a: string, b: string) => a.localeCompare(b, 'ko')

/** Frontmatter keys of one note, merged case-insensitively (value per spelling). */
function lowerKeys(note: ReadNote): Map<string, [string, unknown][]> {
  const keys = new Map<string, [string, unknown][]>()
  for (const [raw, value] of Object.entries(note.frontmatter)) {
    const key = observationKey(raw)
    if (key) bucket(keys, key.toLowerCase(), () => []).push([key, value])
  }
  return keys
}

export function missingProperties(
  notes: readonly ReadNote[],
  signal?: AbortSignal,
): FolderCheckMissing[] | undefined {
  const tallies = new Map<
    string,
    { spellings: Map<string, number>; present: Set<string> }
  >()
  for (const note of notes) {
    if (signal?.aborted) return
    for (const [lower, entries] of lowerKeys(note)) {
      const tally = bucket(tallies, lower, () => ({
        spellings: new Map<string, number>(),
        present: new Set<string>(),
      }))
      tally.present.add(note.path)
      for (const spelling of new Set(entries.map(([key]) => key)))
        increment(tally.spellings, spelling)
    }
  }
  const rows: FolderCheckMissing[] = []
  for (const tally of tallies.values()) {
    const count = tally.present.size
    if (!atLeast80(count, notes.length) || count >= notes.length) continue
    const [key] = [...tally.spellings].sort(
      ([a, x], [b, y]) => y - x || byKo(a, b),
    )[0]
    rows.push({
      key,
      presentCount: count,
      missingPaths: notes
        .filter((note) => !tally.present.has(note.path))
        .map((note) => note.path)
        .sort(byKo),
    })
  }
  return rows.sort(
    (a, b) => b.presentCount - a.presentCount || byKo(a.key, b.key),
  )
}

function textValue(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return
  return value.includes('{{') || isLiteralLink(value) ? undefined : value
}

export function spellingVariants(
  notes: readonly ReadNote[],
  signal?: AbortSignal,
): FolderCheckVariants[] | undefined {
  // lower key -> variant key -> spelling -> paths
  const keys = new Map<string, Map<string, Map<string, Set<string>>>>()
  const names = new Map<string, Map<string, number>>()
  for (const note of notes) {
    if (signal?.aborted) return
    for (const [lower, entries] of lowerKeys(note)) {
      const spellings = bucket(names, lower, () => new Map<string, number>())
      for (const spelling of new Set(entries.map(([key]) => key)))
        increment(spellings, spelling)
      for (const [, value] of entries) {
        const text = textValue(value)
        if (text === undefined) continue
        const variants = bucket(
          keys,
          lower,
          () => new Map<string, Map<string, Set<string>>>(),
        )
        const forms = bucket(
          variants,
          variantKey(text),
          () => new Map<string, Set<string>>(),
        )
        bucket(forms, text, () => new Set<string>()).add(note.path)
      }
    }
  }
  const rows: FolderCheckVariants[] = []
  for (const [lower, variants] of keys) {
    const groups = [...variants.values()]
      .filter((spellings) => spellings.size > 1)
      .map((spellings) => ({
        spellings: [...spellings]
          .map(([value, paths]) => ({ value, paths: [...paths].sort(byKo) }))
          .sort(
            (a, b) => b.paths.length - a.paths.length || byKo(a.value, b.value),
          ),
      }))
      .sort(
        (a, b) =>
          b.spellings.reduce((n, s) => n + s.paths.length, 0) -
            a.spellings.reduce((n, s) => n + s.paths.length, 0) ||
          byKo(a.spellings[0].value, b.spellings[0].value),
      )
    if (!groups.length) continue
    const [key] = [...(names.get(lower) ?? [[lower, 1]])].sort(
      ([a, x], [b, y]) => y - x || byKo(a, b),
    )[0]
    rows.push({ key, groups })
  }
  return rows.sort((a, b) => byKo(a.key, b.key))
}

function firstLine(
  cache: CachedMetadata | null | undefined,
  target: string,
): number | undefined {
  for (const entry of [...(cache?.links ?? []), ...(cache?.embeds ?? [])])
    if (getLinkpath(entry.link) === target) return entry.position?.start.line
}

export function brokenLinks(
  app: App,
  files: readonly TFile[],
): FolderCheckBrokenLink[] {
  const byPath = new Map(files.map((file) => [file.path, file]))
  return unresolvedLinkRows(app, files).map((row) => {
    const source = byPath.get(row.source)
    const cache = source ? app.metadataCache.getFileCache(source) : null
    const line = firstLine(cache, row.target)
    return line === undefined ? row : { ...row, line }
  })
}
