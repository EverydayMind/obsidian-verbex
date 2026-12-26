import { conventionMatcher } from './conventionsMatcher'
import {
  type ConventionsAnalysis,
  type ObservedFolder,
} from './conventionsObservations'
import {
  type VaultConventions,
  compareConventionNames,
  folderKey,
  propertyKey,
  tagKey,
} from './conventionsSchema'

export type ConventionsRelevanceInput = {
  request: string
  currentNote?: { path: string; propertyKeys: string[] } | null
  registered?: VaultConventions | null
  analysis?: ConventionsAnalysis | null
}

export function folderLabels(path: string): string[] {
  return path.split('/').map((part) => part.replace(/^\d+[\s·_.-]*/, ''))
}

function matchingCurrentFolder(paths: Iterable<string>, currentPath?: string) {
  if (!currentPath) return
  const current = folderKey(currentPath)
  return [...paths]
    .filter((path) => current.startsWith(path + '/'))
    .sort((a, b) => b.length - a.length)[0]
}

function compareRank(
  a: { name: string; score: number; count: number },
  b: typeof a,
  currentFolder?: string,
) {
  return (
    b.score - a.score ||
    Number(b.name === currentFolder) - Number(a.name === currentFolder) ||
    b.count - a.count ||
    compareConventionNames(a.name, b.name)
  )
}

export function selectConventionsRelevance({
  request,
  currentNote,
  registered,
  analysis,
}: ConventionsRelevanceInput) {
  const score = conventionMatcher(request)
  const observedFolders = new Map(
    (analysis?.folders ?? []).map((folder) => [folderKey(folder.path), folder]),
  )
  const registeredFolders = new Map(
    (registered?.folders ?? []).map((folder) => [
      folderKey(folder.path),
      folder,
    ]),
  )
  const kinds = new Map(
    analysis?.folderKind?.folders.map(({ path, value }) => [
      folderKey(path),
      value,
    ]),
  )
  const folderPaths = new Set([
    ...observedFolders.keys(),
    ...registeredFolders.keys(),
  ])
  const currentFolder = matchingCurrentFolder(folderPaths, currentNote?.path)
  const currentObservedFolder = matchingCurrentFolder(
    observedFolders.keys(),
    currentNote?.path,
  )
  const folderScores = [...folderPaths]
    .map((name) => {
      const entry = registeredFolders.get(name)
      const values =
        entry?.properties?.flatMap((prop) => prop.values ?? []) ?? []
      const kind = kinds.get(name)
      return {
        name,
        score: score(
          folderLabels(name),
          [
            ...(entry?.aliases ?? []),
            ...values.flatMap(({ aliases }) => aliases ?? []),
          ],
          [...(kind ? [kind] : []), ...values.map(({ value }) => value)],
        ),
        count: observedFolders.get(name)?.noteCount ?? 0,
      }
    })
    .filter(
      (entry) =>
        entry.score > 0 ||
        entry.name === currentFolder ||
        entry.name === currentObservedFolder,
    )
  const folders = folderScores
    .sort((a, b) => compareRank(a, b, currentFolder))
    .slice(0, 3)
    .map(({ name }) => name)
  const relatedObservedFolders = folders.flatMap((name): ObservedFolder[] => {
    const folder = observedFolders.get(name)
    return folder ? [folder] : []
  })

  const observedProps = new Map(
    (analysis?.properties ?? []).map((prop) => [propertyKey(prop.key), prop]),
  )
  const registeredProps = new Map(
    (registered?.properties ?? []).map((prop) => [propertyKey(prop.key), prop]),
  )
  const currentKeys = new Set(currentNote?.propertyKeys.map(propertyKey))
  const dominantEnumerations = new Set(
    relatedObservedFolders.flatMap((folder) =>
      folder.properties
        .filter(
          (prop) => prop.enumeration && folder.dominantKeys.includes(prop.key),
        )
        .map(({ key }) => propertyKey(key)),
    ),
  )
  const props = [
    ...new Set([...observedProps.keys(), ...registeredProps.keys()]),
  ].map((name) => {
    const observed = observedProps.get(name)
    const entry = registeredProps.get(name)
    const values = entry?.values ?? []
    return {
      name,
      count: observed?.noteCount ?? 0,
      score: score(
        [name],
        [
          ...(entry?.aliases ?? []),
          ...values.flatMap(({ aliases }) => aliases ?? []),
        ],
        [
          ...values.map(({ value }) => value),
          ...(observed?.values.map(({ name }) => name) ?? []),
        ],
      ),
    }
  })
  const excluded = new Set([
    propertyKey(analysis?.folderKind?.key ?? ''),
    ...(analysis?.commonProperties ?? []).map(({ key }) => propertyKey(key)),
  ])

  return {
    folders,
    observedFolders: relatedObservedFolders,
    registeredProperties: props
      .filter(({ name }) => registeredProps.has(name))
      .map((entry) => ({
        ...entry,
        score:
          entry.score +
          3 *
            (Number(currentKeys.has(entry.name)) +
              Number(dominantEnumerations.has(entry.name))),
      }))
      .filter(({ score }) => score > 0)
      .sort(compareRank)
      .map(({ name }) => name),
    observedProperties: props
      .filter(({ name, score }) => score > 0 && !excluded.has(name))
      .sort(compareRank)
      .flatMap(({ name }) => {
        const prop = observedProps.get(name)
        return prop && (prop.values.length || prop.otherValues) ? [prop] : []
      })
      .slice(0, 3),
    registeredTags: (registered?.tags ?? [])
      .filter((tag) => score(tag.tag.split('/'), tag.aliases) > 0)
      .map(({ tag }) => tagKey(tag)),
  }
}
