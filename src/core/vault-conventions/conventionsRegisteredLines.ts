import { conventionMatcher } from './conventionsMatcher'
import type { selectConventionsRelevance } from './conventionsRelevance'
import {
  type VaultConventions,
  folderKey,
  propertyKey,
  tagKey,
} from './conventionsSchema'
import {
  otherRegistered,
  registeredFolderLine,
  registeredFolderProperty,
  registeredPropertyLine,
  registeredTagLine,
  registeredValueLine,
  ruleLine,
} from './conventionsText'

export function makeRegisteredLines(
  doc: VaultConventions | null,
  relevant: ReturnType<typeof selectConventionsRelevance>,
) {
  const folders = (doc?.folders ?? []).map((folder) => ({
    entry: {
      ...folder,
      properties: folder.properties?.map((prop) => ({
        ...prop,
        values: prop.values ? [...prop.values] : undefined,
      })),
    },
    relevant: relevant.folders.includes(folderKey(folder.path)),
    aliases: folder.aliases,
  }))
  const rank = new Map(relevant.folders.map((path, index) => [path, index]))
  folders.sort(
    (a, b) =>
      (rank.get(folderKey(a.entry.path)) ?? 3) -
      (rank.get(folderKey(b.entry.path)) ?? 3),
  )
  const properties = (doc?.properties ?? [])
    .filter(({ key }) =>
      relevant.registeredProperties.includes(propertyKey(key)),
    )
    .map((entry) => ({ entry, values: [...(entry.values ?? [])] }))
  const tags = (doc?.tags ?? []).filter(({ tag }) =>
    relevant.registeredTags.includes(tagKey(tag)),
  )
  return {
    rules: [...(doc?.rules ?? [])],
    folders,
    properties,
    tags,
    otherProperties: (doc?.properties ?? [])
      .filter((entry) => !properties.some((prop) => prop.entry === entry))
      .map(({ key }) => key),
    otherTags: (doc?.tags ?? [])
      .filter((entry) => !tags.includes(entry))
      .map(({ tag }) => tag),
    countsOnly: false,
  }
}

type RegisteredLines = ReturnType<typeof makeRegisteredLines>

export function renderRegistered(lines: RegisteredLines): string[] {
  return [
    ...lines.rules.map(ruleLine),
    ...lines.folders.flatMap(({ entry, aliases, relevant }) => [
      registeredFolderLine(entry, aliases),
      ...(relevant
        ? (entry.properties ?? []).flatMap(registeredFolderProperty)
        : []),
    ]),
    ...lines.properties.flatMap(({ entry, values }) => [
      registeredPropertyLine(entry),
      ...values.map(registeredValueLine),
    ]),
    ...lines.tags.map(registeredTagLine),
    ...(lines.otherProperties.length
      ? [otherRegistered('property', lines.otherProperties, lines.countsOnly)]
      : []),
    ...(lines.otherTags.length
      ? [otherRegistered('tag', lines.otherTags, lines.countsOnly)]
      : []),
  ]
}

export function aliasExample(lines: RegisteredLines, request: string) {
  const score = conventionMatcher(request)
  const values = [
    ...lines.folders
      .filter(({ relevant }) => relevant)
      .flatMap(({ entry }) =>
        (entry.properties ?? []).map(({ key, values }) => ({
          key,
          values: values ?? [],
        })),
      ),
    ...lines.properties.map(({ entry, values }) => ({
      key: entry.key,
      values,
    })),
  ]
  for (const { key, values: entries } of values) {
    for (const { value, aliases } of entries) {
      const alias = aliases?.find((name) => score([], [name]) > 0)
      if (alias) return { key, value, alias }
    }
  }
}
