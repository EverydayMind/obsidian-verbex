import type { App } from 'obsidian'

import type { VerbexSettings } from '../../settings/schema/setting.types'
import { configuredTemplatesFolder } from '../obsidian-core/templatesSettings'

import {
  assignTemplates,
  findCommonProperties,
  findFolderKind,
} from './conventionsFolderKinds'
import {
  type Template,
  collectTemplate,
  commonNameFormat,
  frontmatterLinks,
  isConventionSource,
  nameFormats,
  observationKey,
  propertyTagsFor,
  tagsFor,
} from './conventionsNoteMetadata'
import {
  type ConventionsAnalysis,
  type NameFormat,
  OBSERVATION_LIMITS,
  type ObservedFolder,
  type PropertyTallies,
  atLeast80,
  bucket,
  cleanObservation,
  increment,
  propertySample,
  ranked,
  tallyProperty,
} from './conventionsObservations'
import { observedProperty } from './conventionsPropertySummary'
import { compareConventionNames } from './conventionsSchema'

export type ConventionsAnalysisOptions = { templatesFolder?: string }
type FolderTally = {
  noteCount: number
  properties: PropertyTallies
  names: Map<NameFormat, number>
  tags: Map<string, number>
  propertyTags: Map<string, number>
}
type TagTally = {
  count: number
  folders: Map<string, number>
  cooccurring: Map<string, number>
}
function foldersFor(path: string): string[] {
  const parts = path.split('/').slice(0, -1)
  return parts
    .slice(0, 2)
    .map((_, index) => parts.slice(0, index + 1).join('/'))
}

function tallyTags(
  tallies: Map<string, TagTally>,
  tags: string[],
  folder?: string,
) {
  for (const tag of tags) {
    const tally = bucket(
      tallies,
      tag,
      (): TagTally => ({
        count: 0,
        folders: new Map(),
        cooccurring: new Map(),
      }),
    )
    tally.count++
    if (folder) increment(tally.folders, folder)
    for (const other of tags)
      if (other !== tag) increment(tally.cooccurring, other)
  }
}

function folderProfiles(
  folders: Map<string, FolderTally>,
  commonKeys: Set<string>,
): ObservedFolder[] {
  const profiles: ObservedFolder[] = []
  for (const [path, tally] of folders) {
    const parent = path.includes('/')
      ? folders.get(path.split('/')[0])
      : undefined
    if (
      tally.noteCount < 3 ||
      (parent && tally.noteCount * 5 > parent.noteCount * 4)
    )
      continue
    const properties = [...tally.properties]
      .filter(([key]) => !commonKeys.has(key))
      .sort(([a], [b]) => compareConventionNames(a, b))
      .map(([key, property]) => observedProperty(key, property, true))
    const dominantKeys = properties
      .filter((prop) => atLeast80(prop.noteCount, tally.noteCount))
      .map(({ key }) => key)
    const nameFormat = commonNameFormat(tally.names, tally.noteCount)
    const listed = ranked(tally.tags)
      .filter(({ count }) => count * 2 >= tally.noteCount)
      .slice(0, 5)
      .map((tag) => ({ ...tag, own: tally.propertyTags.get(tag.name) ?? 0 }))
    if (
      !nameFormat &&
      !dominantKeys.length &&
      !listed.length &&
      !properties.some(
        (prop) =>
          prop.dominantValue !== undefined ||
          prop.values.length > 0 ||
          prop.shape !== undefined ||
          prop.otherValues > 0,
      )
    )
      continue
    profiles.push({
      path,
      noteCount: tally.noteCount,
      nameFormat,
      properties,
      dominantKeys,
      // Most notes with the tag have it in the property, or most have it in their text.
      propertyTags: listed
        .filter(({ own, count }) => own * 2 >= count)
        .map(({ name, own }) => ({ name, count: own })),
      tags: listed
        .filter(({ own, count }) => own * 2 < count)
        .map(({ name, count }) => ({ name, count })),
      templates: [],
      subfolders: [],
    })
  }
  const byPath = new Map(profiles.map((folder) => [folder.path, folder]))
  for (const { path } of profiles) {
    if (path.includes('/'))
      byPath.get(path.split('/')[0])?.subfolders.push(path)
  }
  for (const folder of profiles) folder.subfolders.sort(compareConventionNames)
  return profiles.sort((a, b) => compareConventionNames(a.path, b.path))
}

export function analyzeVaultConventions(
  app: App,
  settings: VerbexSettings,
  options: ConventionsAnalysisOptions = {},
): ConventionsAnalysis {
  const start = performance.now()
  const files = app.vault.getMarkdownFiles()
  if (files.length > OBSERVATION_LIMITS.notes) {
    return {
      noteCount: 0,
      scannedCount: files.length,
      elapsedMs: performance.now() - start,
      skipped: true,
      commonProperties: [],
      folders: [],
      properties: [],
      tags: [],
      folderKind: null,
    }
  }
  const templatesFolder =
    options.templatesFolder ?? configuredTemplatesFolder(app)
  const folders = new Map<string, FolderTally>()
  const properties: PropertyTallies = new Map()
  const tags = new Map<string, TagTally>()
  const templates: Template[] = []
  let noteCount = 0
  for (const file of files) {
    if (file.extension !== 'md' || !isConventionSource(app, settings, file))
      continue
    const cache = app.metadataCache?.getFileCache?.(file) ?? null
    if (templatesFolder && file.path.startsWith(templatesFolder + '/')) {
      const template = collectTemplate(file.path, cache)
      if (template) templates.push(template)
      continue
    }
    noteCount++
    const paths = foldersFor(file.path).flatMap(
      (path) => cleanObservation(path) ?? [],
    )
    const parent = cleanObservation(
      file.path.slice(0, Math.max(0, file.path.lastIndexOf('/'))),
    )
    const propertyTags = propertyTagsFor(cache)
    const noteTags = tagsFor(cache, propertyTags)
    tallyTags(tags, noteTags, parent)
    const links = frontmatterLinks(app, settings, file, cache)
    const samples = Object.entries(cache?.frontmatter ?? {}).flatMap(
      ([rawKey, value]) => {
        const key = observationKey(rawKey)
        const targets = links.get(rawKey)
        return (
          (key &&
            propertySample(key, value, targets !== undefined, [
              ...(targets ?? []),
            ])) ||
          []
        )
      },
    )
    const distinctSamples = new Map(
      samples.map((sample) => [sample.key, sample]),
    )
    for (const sample of distinctSamples.values())
      tallyProperty(properties, sample, noteCount, parent ? [parent] : [])
    const names = nameFormats(file.basename)
    for (const path of paths) {
      const folder = bucket(
        folders,
        path,
        (): FolderTally => ({
          noteCount: 0,
          properties: new Map(),
          names: new Map(),
          tags: new Map(),
          propertyTags: new Map(),
        }),
      )
      folder.noteCount++
      for (const sample of distinctSamples.values())
        tallyProperty(folder.properties, sample, noteCount)
      for (const name of names) increment(folder.names, name)
      for (const tag of noteTags) increment(folder.tags, tag)
      for (const tag of propertyTags) increment(folder.propertyTags, tag)
    }
  }
  const commonProperties = findCommonProperties(properties, noteCount)
  const commonKeys = new Set(commonProperties.map(({ key }) => key))
  const profiles = folderProfiles(folders, commonKeys)
  const folderKind = findFolderKind(profiles)
  assignTemplates(profiles, templates, commonKeys, folderKind?.key)
  return {
    noteCount,
    scannedCount: files.length,
    elapsedMs: performance.now() - start,
    skipped: false,
    folders: profiles,
    folderKind,
    commonProperties,
    properties: [...properties]
      .sort(([a], [b]) => compareConventionNames(a, b))
      .map(([key, property]) => observedProperty(key, property, false)),
    tags: [...tags]
      .map(([name, tally]) => ({
        name,
        count: tally.count,
        folders: ranked(tally.folders).slice(0, 3),
        cooccurring: ranked(tally.cooccurring).slice(0, 5),
      }))
      .sort(
        (a, b) => b.count - a.count || compareConventionNames(a.name, b.name),
      ),
  }
}
