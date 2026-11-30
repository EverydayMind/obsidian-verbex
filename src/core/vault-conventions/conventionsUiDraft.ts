import {
  type ConventionFolder,
  type ConventionProperty,
  type ConventionTag,
  type VaultConventions,
  folderKey,
  propertyKey,
  tagKey,
} from './conventionsSchema'

export type ValueDraft = {
  meaning: string
  aliasesText: string
}

export type FolderPropertyDraft = {
  key: string
  values: Record<string, string>
}

export type FolderDraft = {
  path: string
  meaning: string
  aliasesText: string
  properties: Record<string, FolderPropertyDraft>
}

export type PropertyDraft = {
  key: string
  meaning: string
  aliasesText: string
  values: Record<string, ValueDraft>
}

export type TagDraft = {
  tag: string
  meaning: string
  aliasesText: string
}

export type ConventionsDraft = {
  folders: Record<string, FolderDraft>
  properties: Record<string, PropertyDraft>
  tags: Record<string, TagDraft>
  rules: string[]
}

/** Draft records are keyed by user data, so only own keys are real entries. */
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined
}

function setOwn<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
}

export function parseAliasesInput(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function formatAliasesInput(aliases?: string[]): string {
  return (aliases ?? []).join(', ')
}

export function normalizeMeaning(text: string): string {
  return /[\p{Cc}\p{Zl}\p{Zp}]/u.test(text) ? text : text.trim()
}

export function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function hasTextOrAliases(meaning: string, aliasesText: string): boolean {
  return meaning.trim().length > 0 || parseAliasesInput(aliasesText).length > 0
}

export function createConventionsDraft(
  doc: VaultConventions | null,
): ConventionsDraft {
  const folders: Record<string, FolderDraft> = {}
  const properties: Record<string, PropertyDraft> = {}
  const tags: Record<string, TagDraft> = {}
  if (!doc) return { folders, properties, tags, rules: [] }

  for (const folder of doc.folders) {
    const fKey = folderKey(folder.path)
    const folderProps: Record<string, FolderPropertyDraft> = {}
    for (const prop of folder.properties ?? []) {
      const values: Record<string, string> = {}
      for (const value of prop.values ?? []) {
        setOwn(values, value.value, value.meaning ?? '')
      }
      setOwn(folderProps, propertyKey(prop.key), { key: prop.key, values })
    }
    setOwn(folders, fKey, {
      path: folder.path,
      meaning: folder.meaning ?? '',
      aliasesText: formatAliasesInput(folder.aliases),
      properties: folderProps,
    })
  }

  for (const prop of doc.properties) {
    const values: Record<string, ValueDraft> = {}
    for (const value of prop.values ?? []) {
      setOwn(values, value.value, {
        meaning: value.meaning ?? '',
        aliasesText: formatAliasesInput(value.aliases),
      })
    }
    setOwn(properties, propertyKey(prop.key), {
      key: prop.key,
      meaning: prop.meaning ?? '',
      aliasesText: formatAliasesInput(prop.aliases),
      values,
    })
  }

  for (const tag of doc.tags) {
    setOwn(tags, tagKey(tag.tag), {
      tag: tag.tag,
      meaning: tag.meaning ?? '',
      aliasesText: formatAliasesInput(tag.aliases),
    })
  }

  return { folders, properties, tags, rules: [...doc.rules] }
}

export function folderPropertyRetained(
  initProp: ConventionProperty | undefined,
  draftProp: FolderPropertyDraft | undefined,
): boolean {
  if (initProp?.meaning?.trim() || initProp?.aliases?.length) return true
  const valueNames = new Set([
    ...(initProp?.values?.map((v) => v.value) ?? []),
    ...Object.keys(draftProp?.values ?? {}),
  ])
  for (const valueName of valueNames) {
    const initVal = initProp?.values?.find((v) => v.value === valueName)
    const meaning =
      (draftProp ? own(draftProp.values, valueName) : undefined) ??
      initVal?.meaning ??
      ''
    if (meaning.trim().length > 0 || Boolean(initVal?.aliases?.length)) {
      return true
    }
  }
  return false
}

export function isFolderWillDelete(
  initFolder: ConventionFolder | undefined,
  draftFolder: FolderDraft | undefined,
): boolean {
  if (!initFolder || !draftFolder) return false
  if (hasTextOrAliases(draftFolder.meaning, draftFolder.aliasesText)) {
    return false
  }
  const propKeys = new Set([
    ...(initFolder.properties?.map((p) => propertyKey(p.key)) ?? []),
    ...Object.keys(draftFolder.properties),
  ])
  for (const pKey of propKeys) {
    const initProp = initFolder.properties?.find(
      (p) => propertyKey(p.key) === pKey,
    )
    if (folderPropertyRetained(initProp, own(draftFolder.properties, pKey))) {
      return false
    }
  }
  return true
}

export function isPropertyWillDelete(
  initProp: ConventionProperty | undefined,
  draftProp: PropertyDraft | undefined,
): boolean {
  if (!initProp || !draftProp) return false
  if (hasTextOrAliases(draftProp.meaning, draftProp.aliasesText)) return false
  const valueNames = new Set([
    ...(initProp.values?.map((v) => v.value) ?? []),
    ...Object.keys(draftProp.values),
  ])
  for (const valueName of valueNames) {
    const initVal = initProp.values?.find((v) => v.value === valueName)
    const draftVal = own(draftProp.values, valueName)
    const meaning = draftVal ? draftVal.meaning : (initVal?.meaning ?? '')
    const aliasesText = draftVal
      ? draftVal.aliasesText
      : formatAliasesInput(initVal?.aliases)
    if (hasTextOrAliases(meaning, aliasesText)) return false
  }
  return true
}

export function updateFolderDraft(
  draft: ConventionsDraft,
  path: string,
  updater: (prev: FolderDraft) => FolderDraft,
): ConventionsDraft {
  const key = folderKey(path)
  const prev = own(draft.folders, key) ?? {
    path,
    meaning: '',
    aliasesText: '',
    properties: {},
  }
  const folders = { ...draft.folders }
  setOwn(folders, key, updater(prev))
  return { ...draft, folders }
}

export function updatePropertyDraft(
  draft: ConventionsDraft,
  key: string,
  updater: (prev: PropertyDraft) => PropertyDraft,
): ConventionsDraft {
  const pKey = propertyKey(key)
  const prev = own(draft.properties, pKey) ?? {
    key,
    meaning: '',
    aliasesText: '',
    values: {},
  }
  const properties = { ...draft.properties }
  setOwn(properties, pKey, updater(prev))
  return { ...draft, properties }
}

export function updateTagDraft(
  draft: ConventionsDraft,
  tag: string,
  updater: (prev: TagDraft) => TagDraft,
): ConventionsDraft {
  const key = tagKey(tag)
  const prev = own(draft.tags, key) ?? { tag, meaning: '', aliasesText: '' }
  const tags = { ...draft.tags }
  setOwn(tags, key, updater(prev))
  return { ...draft, tags }
}

export function isTagWillDelete(
  initTag: ConventionTag | undefined,
  draftTag: TagDraft | undefined,
): boolean {
  if (!initTag || !draftTag) return false
  return !hasTextOrAliases(draftTag.meaning, draftTag.aliasesText)
}
