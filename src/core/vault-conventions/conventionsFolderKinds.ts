import type { Template } from './conventionsNoteMetadata'
import {
  type ConventionsAnalysis,
  type ObservedFolder,
  type PropertyTallies,
  atLeast80,
  bucket,
} from './conventionsObservations'
import { compareConventionNames } from './conventionsSchema'

export function findCommonProperties(
  properties: PropertyTallies,
  noteCount: number,
): ConventionsAnalysis['commonProperties'] {
  return [...properties]
    .filter(([, tally]) => atLeast80(tally.noteCount, noteCount))
    .sort(([a], [b]) => compareConventionNames(a, b))
    .flatMap(([key, tally]) => {
      const [best] = [...tally.values.values()]
        .filter(({ notes }) => notes.length * 20 >= tally.noteCount * 19)
        .sort(
          (a, b) =>
            b.notes.length - a.notes.length ||
            compareConventionNames(a.label ?? '', b.label ?? ''),
        )
      return best?.label === undefined ? [] : [{ key, value: best.label }]
    })
}

export function findFolderKind(
  folders: ObservedFolder[],
): ConventionsAnalysis['folderKind'] {
  const keys = new Map<string, { path: string; value: string }[]>()
  for (const folder of folders) {
    for (const { key, dominantValue } of folder.properties) {
      if (dominantValue !== undefined)
        bucket(keys, key, () => []).push({
          path: folder.path,
          value: dominantValue,
        })
    }
  }
  const candidates = [...keys]
    .filter(
      ([, pairs]) =>
        pairs.length >= 3 &&
        new Set(pairs.map(({ value }) => value)).size === pairs.length,
    )
    .sort(
      ([a, x], [b, y]) => y.length - x.length || compareConventionNames(a, b),
    )
  const winner = candidates[0]
  return winner ? { key: winner[0], folders: winner[1] } : null
}

export function assignTemplates(
  folders: ObservedFolder[],
  templates: Template[],
  commonKeys: Set<string>,
  kindKey?: string,
) {
  const byPair = new Map<string, string[]>()
  for (const { path, pairs } of templates) {
    for (const [key, value] of pairs) {
      if (!commonKeys.has(key) && (kindKey === undefined || key === kindKey))
        bucket(byPair, key + '\0' + value, () => []).push(path)
    }
  }
  for (const folder of folders) {
    const matches = folder.properties.flatMap(({ key, dominantValue }) =>
      dominantValue === undefined
        ? []
        : (byPair.get(key + '\0' + dominantValue) ?? []),
    )
    folder.templates = [...new Set(matches)].sort(compareConventionNames)
  }
}
