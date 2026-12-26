import { type App, parseYaml } from 'obsidian'

import { L } from '../../i18n/modelText'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import { stripKoreanParticle } from '../rag/bm25'
import { matchesSourcePattern } from '../rag/documentSources/indexableSources'

import { conventionMatcher } from './conventionsMatcher'
import { cleanObservation } from './conventionsObservations'
import { folderLabels } from './conventionsRelevance'
import { folderKey } from './conventionsSchema'
import { code } from './conventionsText'

/** A column name that a person chose in a Base, and the property behind it. */
export type BaseLabel = {
  label: string
  property: string
  base: string
  /** The folders whose notes the Base shows; empty when it names none. */
  folders: string[]
}
type Read = { mtime: number; size: number; labels: BaseLabel[] }

const MAX_BASES = 100
const MAX_BYTES = 64 * 1024
const MAX_SHOWN = 6
const FOLDER = /(?:inFolder\(|file\.folder\s*==)\s*(["'])(.+?)\1/g
const reads = new WeakMap<App, Map<string, Read>>()

type ParsedBase = {
  properties?: unknown
  filters?: unknown
  views?: unknown
} | null

const strings = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(strings)
      : []

export function parseBaseLabels(text: string, base: string): BaseLabel[] {
  let parsed: ParsedBase
  try {
    parsed = parseYaml(text) as ParsedBase
  } catch {
    return []
  }
  const columns = parsed?.properties
  if (!columns || typeof columns !== 'object') return []
  const views = Array.isArray(parsed?.views) ? parsed.views : []
  const filters = [
    parsed?.filters,
    ...views.map((view) => (view as { filters?: unknown } | null)?.filters),
  ]
  const folders = [...strings(filters).join('\n').matchAll(FOLDER)].map(
    ([, , path]) => folderKey(path),
  )
  return Object.entries(columns).flatMap(([key, column]) => {
    const name = (column as { displayName?: unknown } | null)?.displayName
    const label = typeof name === 'string' ? cleanObservation(name) : undefined
    const property = cleanObservation(key.replace(/^note\./, ''))
    return label && property && label.toLowerCase() !== property.toLowerCase()
      ? [{ label, property, base, folders }]
      : []
  })
}

/** Reads the vault's Bases, each again only after it has changed. A Base that cannot be read is left out. */
export async function baseLabelsOf(
  app: App,
  settings: VerbexSettings,
): Promise<BaseLabel[]> {
  try {
    const known = reads.get(app) ?? new Map<string, Read>()
    reads.set(app, known)
    const hidden = [
      ...settings.verbex.search.excludePaths,
      ...settings.ragOptions.excludePatterns,
    ]
    const files = app.vault
      .getFiles()
      .filter(
        ({ path, extension, stat }) =>
          extension === 'base' &&
          stat.size <= MAX_BYTES &&
          !isAiPrivatePath(path) &&
          !path.split('/').some((part) => part.startsWith('.')) &&
          !hidden.some((pattern) => matchesSourcePattern(path, pattern)),
      )
      .slice(0, MAX_BASES)
    const found = await Promise.all(
      files.map(async (file) => {
        const { mtime, size } = file.stat
        const seen = known.get(file.path)
        if (seen?.mtime === mtime && seen.size === size) return seen.labels
        const text = await app.vault.cachedRead(file).catch(() => '')
        const labels = parseBaseLabels(text, file.path)
        known.set(file.path, { mtime, size, labels })
        return labels
      }),
    )
    return found.flat()
  } catch {
    return []
  }
}

const words = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** What may stand behind a Korean name: a particle, or `별` (by each) with or without one. */
function isEnding(rest: string): boolean {
  const particle = rest.startsWith('별') ? rest.slice(1) : rest
  return !particle || stripKoreanParticle('__' + particle) === '__'
}

/** Whether the words of the label stand in the request, the last one also with an ending. */
function says(request: string[], label: string): boolean {
  const wanted = words(label)
  if (Array.from(wanted.join('')).length < 2) return false
  return request.some((_, start) =>
    wanted.every((word, index) => {
      const said = request[start + index] ?? ''
      return index === wanted.length - 1
        ? said.startsWith(word) && isEnding(said.slice(word.length))
        : said === word
    }),
  )
}

const within = (a: string, b: string) => a === b || a.startsWith(b + '/')
const target = (property: string) =>
  /^(?:file|formula)\./.test(property)
    ? code(property)
    : L({ ko: '속성 ', en: 'property ' }) + code(property)

/**
 * People name a column as their Base shows it. The same name can stand for different properties in two Bases, so only
 * Bases on the folders of this request count, and those that name no folder.
 */
export function baseLabelLine(
  labels: BaseLabel[],
  request: string,
  requestFolders: string[],
): string | null {
  const said = words(request)
  const score = conventionMatcher(request)
  const found = labels.filter(
    ({ label, folders }) =>
      says(said, label) &&
      (!folders.length ||
        folders.some(
          (shown) =>
            score(folderLabels(shown)) > 0 ||
            requestFolders.some(
              (asked) => within(asked, shown) || within(shown, asked),
            ),
        )),
  )
  const shown = found
    .filter(
      ({ label, property }, index) =>
        found.findIndex(
          (other) => other.label === label && other.property === property,
        ) === index,
    )
    .slice(0, MAX_SHOWN)
  if (!shown.length) return null
  const parts = [...new Set(shown.map(({ base }) => base))].map(
    (base) =>
      shown
        .filter((entry) => entry.base === base)
        .map(({ label, property }) => `'${label}' → ${target(property)}`)
        .join(', ') + ` (${code(base)})`,
  )
  return (
    L({
      ko: '- 요청에 나온 이름 가운데 Base의 표시 이름: ',
      en: '- Names in the request that are display names in a Base: ',
    }) + parts.join('; ')
  )
}
