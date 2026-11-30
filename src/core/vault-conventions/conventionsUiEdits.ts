import type { ConventionEdit, ConventionEditResult } from './conventionsEdit'
import {
  type ConventionFolder,
  type ConventionProperty,
  type VaultConventions,
  folderKey,
  propertyKey,
  tagKey,
} from './conventionsSchema'
import {
  type ConventionsDraft,
  type FolderDraft,
  type PropertyDraft,
  folderPropertyRetained,
  formatAliasesInput,
  isFolderWillDelete,
  isPropertyWillDelete,
  isTagWillDelete,
  normalizeMeaning,
  own,
  parseAliasesInput,
} from './conventionsUiDraft'

export type TaggedConventionEdit = {
  targetKey: string
  edit: ConventionEdit
}

type PropertyEdit = Extract<ConventionEdit, { kind: 'property' }>
type ValueEdits = NonNullable<PropertyEdit['values']>

/**
 * Only fields whose raw text differs from the initial draft text count as
 * changed, so entries the user never touched are not rewritten (an alias like
 * "ACME, Inc." must not be split by the comma-separated input).
 */
function changedFields(
  initMeaning: string | undefined,
  meaning: string,
  initAliases: string[] | undefined,
  aliasesText: string,
): { meaning?: string; aliases?: string[] } {
  return {
    ...(meaning !== (initMeaning ?? '')
      ? { meaning: normalizeMeaning(meaning) }
      : {}),
    ...(aliasesText !== formatAliasesInput(initAliases)
      ? { aliases: parseAliasesInput(aliasesText) }
      : {}),
  }
}

const hasKeys = (value: object) => Object.keys(value).length > 0

function diffFolder(
  initFolder: ConventionFolder | undefined,
  draftFolder: FolderDraft,
  out: TaggedConventionEdit[],
) {
  const path = initFolder?.path ?? draftFolder.path
  if (isFolderWillDelete(initFolder, draftFolder)) {
    out.push({
      targetKey: `folder:${folderKey(path)}`,
      edit: { kind: 'folder', path, remove: true },
    })
    return
  }

  const changed = changedFields(
    initFolder?.meaning,
    draftFolder.meaning,
    initFolder?.aliases,
    draftFolder.aliasesText,
  )
  if (hasKeys(changed)) {
    out.push({
      targetKey: `folder:${folderKey(path)}`,
      edit: { kind: 'folder', path, ...changed },
    })
  }

  const propKeys = new Set([
    ...(initFolder?.properties?.map((p) => propertyKey(p.key)) ?? []),
    ...Object.keys(draftFolder.properties),
  ])
  for (const pKey of propKeys) {
    const initProp = initFolder?.properties?.find(
      (p) => propertyKey(p.key) === pKey,
    )
    const draftProp = own(draftFolder.properties, pKey)
    if (!draftProp) continue
    const propKeyName = initProp?.key ?? draftProp.key
    const valueNames = new Set([
      ...(initProp?.values?.map((v) => v.value) ?? []),
      ...Object.keys(draftProp.values),
    ])
    const changedValues: ValueEdits = []
    for (const valueName of valueNames) {
      const initVal = initProp?.values?.find((v) => v.value === valueName)
      const initValMeaning = initVal?.meaning ?? ''
      const draftRaw = own(draftProp.values, valueName)
      if (draftRaw === undefined || draftRaw === initValMeaning) continue
      const nextValMeaning = normalizeMeaning(draftRaw)
      if (initVal && nextValMeaning === '' && !initVal.aliases?.length) {
        changedValues.push({ value: valueName, remove: true })
      } else if (nextValMeaning !== '' || initVal) {
        changedValues.push({ value: valueName, meaning: nextValMeaning })
      }
    }
    if (!changedValues.length) continue
    const retained = !initProp || folderPropertyRetained(initProp, draftProp)
    out.push({
      targetKey: `folder-prop:${folderKey(path)}:${pKey}`,
      edit: {
        kind: 'property',
        key: propKeyName,
        folder: path,
        ...(retained ? { values: changedValues } : { remove: true }),
      },
    })
  }
}

function diffProperty(
  initProp: ConventionProperty | undefined,
  draftProp: PropertyDraft,
  out: TaggedConventionEdit[],
) {
  const key = initProp?.key ?? draftProp.key
  const pKey = propertyKey(key)
  if (isPropertyWillDelete(initProp, draftProp)) {
    out.push({
      targetKey: `property:${pKey}`,
      edit: { kind: 'property', key, remove: true },
    })
    return
  }

  const changed = changedFields(
    initProp?.meaning,
    draftProp.meaning,
    initProp?.aliases,
    draftProp.aliasesText,
  )

  const valueNames = new Set([
    ...(initProp?.values?.map((v) => v.value) ?? []),
    ...Object.keys(draftProp.values),
  ])
  const changedValues: ValueEdits = []
  for (const valueName of valueNames) {
    const initVal = initProp?.values?.find((v) => v.value === valueName)
    const draftVal = own(draftProp.values, valueName)
    if (!draftVal) continue
    const vChanged = changedFields(
      initVal?.meaning,
      draftVal.meaning,
      initVal?.aliases,
      draftVal.aliasesText,
    )
    if (!hasKeys(vChanged)) continue
    const nextMeaning = normalizeMeaning(draftVal.meaning)
    const nextAliases = parseAliasesInput(draftVal.aliasesText)
    if (initVal && nextMeaning === '' && nextAliases.length === 0) {
      changedValues.push({ value: valueName, remove: true })
    } else if (nextMeaning !== '' || nextAliases.length > 0 || initVal) {
      changedValues.push({ value: valueName, ...vChanged })
    }
  }

  if (hasKeys(changed) || changedValues.length) {
    out.push({
      targetKey: `property:${pKey}`,
      edit: {
        kind: 'property',
        key,
        ...changed,
        ...(changedValues.length ? { values: changedValues } : {}),
      },
    })
  }
}

function diffTags(
  initialDoc: VaultConventions | null,
  draft: ConventionsDraft,
  out: TaggedConventionEdit[],
) {
  const initTags = new Map(
    (initialDoc?.tags ?? []).map((t) => [tagKey(t.tag), t]),
  )
  for (const tKey of new Set([
    ...initTags.keys(),
    ...Object.keys(draft.tags),
  ])) {
    const initTag = initTags.get(tKey)
    const draftTag = own(draft.tags, tKey)
    if (!draftTag) continue
    const tag = initTag?.tag ?? draftTag.tag
    if (isTagWillDelete(initTag, draftTag)) {
      out.push({
        targetKey: `tag:${tKey}`,
        edit: { kind: 'tag', tag, remove: true },
      })
      continue
    }
    const changed = changedFields(
      initTag?.meaning,
      draftTag.meaning,
      initTag?.aliases,
      draftTag.aliasesText,
    )
    if (hasKeys(changed)) {
      out.push({
        targetKey: `tag:${tKey}`,
        edit: { kind: 'tag', tag, ...changed },
      })
    }
  }
}

export function buildConventionEdits(
  initialDoc: VaultConventions | null,
  draft: ConventionsDraft,
): TaggedConventionEdit[] {
  const out: TaggedConventionEdit[] = []
  const initFolders = new Map(
    (initialDoc?.folders ?? []).map((f) => [folderKey(f.path), f]),
  )
  for (const fKey of new Set([
    ...initFolders.keys(),
    ...Object.keys(draft.folders),
  ])) {
    const draftFolder = own(draft.folders, fKey)
    if (draftFolder) diffFolder(initFolders.get(fKey), draftFolder, out)
  }

  const initProps = new Map(
    (initialDoc?.properties ?? []).map((p) => [propertyKey(p.key), p]),
  )
  for (const pKey of new Set([
    ...initProps.keys(),
    ...Object.keys(draft.properties),
  ])) {
    const draftProp = own(draft.properties, pKey)
    if (draftProp) diffProperty(initProps.get(pKey), draftProp, out)
  }

  diffTags(initialDoc, draft, out)

  const initRules = initialDoc?.rules ?? []
  for (const rule of initRules) {
    if (!draft.rules.includes(rule)) {
      out.push({
        targetKey: `rule:${rule}`,
        edit: { kind: 'rule', text: rule, remove: true },
      })
    }
  }
  for (const rule of draft.rules) {
    if (!initRules.includes(rule)) {
      out.push({
        targetKey: `rule:${rule}`,
        edit: { kind: 'rule', text: rule },
      })
    }
  }

  return out
}

export type EditIssue = {
  edit?: ConventionEdit
  field: string
  message: string
}

const rawIssue = (issue: EditIssue) =>
  issue.field ? `${issue.field}: ${issue.message}` : issue.message

/** `format` turns an issue into display text; the default keeps raw text. */
export function mapEditErrorsToTargets(
  taggedEdits: readonly TaggedConventionEdit[],
  errors: Extract<ConventionEditResult, { ok: false }>['errors'],
  format: (issue: EditIssue) => string = rawIssue,
): { fieldErrors: Record<string, string>; generalErrors: string[] } {
  const fieldErrors: Record<string, string> = {}
  const generalErrors: string[] = []
  const add = (key: string, detail: string) => {
    fieldErrors[key] = fieldErrors[key]
      ? `${fieldErrors[key]}; ${detail}`
      : detail
  }
  for (const error of errors) {
    const tagged = taggedEdits[error.index]
    const detail = format({
      edit: tagged?.edit,
      field: error.field,
      message: error.message,
    })
    if (!tagged) {
      generalErrors.push(detail)
      continue
    }
    const valueMatch = /^values\.(\d+)/.exec(error.field)
    if (
      valueMatch &&
      tagged.edit.kind === 'property' &&
      tagged.edit.values?.[Number(valueMatch[1])]
    ) {
      const valueName = tagged.edit.values[Number(valueMatch[1])].value
      add(`${tagged.targetKey}:${valueName}`, detail)
      continue
    }
    add(tagged.targetKey, detail)
  }
  return { fieldErrors, generalErrors }
}
