import { z } from 'zod'

import { L } from '../../i18n/modelText'

import {
  CONVENTIONS_LIMITS,
  type ConventionProperty,
  type ConventionValue,
  type VaultConventions,
  aliasesField,
  folderField,
  folderKey,
  hasDescription,
  meaningField,
  propertyField,
  propertyKey,
  ruleField,
  serializeVaultConventions,
  tagField,
  tagKey,
  valueField,
  vaultConventionsSchema,
} from './conventionsSchema'

const remove = z.literal(true).optional()
const description = { meaning: meaningField, aliases: aliasesField, remove }
function editObject<T extends z.ZodRawShape>(shape: T) {
  const fields = Object.keys(shape).join(', ')
  return z.strictObject(shape, {
    error: (issue) => {
      if (issue.code !== 'unrecognized_keys') return
      const keys = issue.keys.join(', ')
      return L({
        ko: `알 수 없는 필드(${keys})입니다. 사용할 수 있는 필드만 넣습니다(${fields}).`,
        en: `Unrecognized fields (${keys}). Use only the allowed fields (${fields}).`,
      })
    },
  })
}
const valueEdit = editObject({ value: valueField, ...description })
export const conventionEditSchema = z.discriminatedUnion('kind', [
  editObject({ kind: z.literal('folder'), path: folderField, ...description }),
  editObject({
    kind: z.literal('property'),
    key: propertyField,
    folder: folderField.optional(),
    values: z.array(valueEdit).optional(),
    ...description,
  }),
  editObject({ kind: z.literal('tag'), tag: tagField, ...description }),
  editObject({ kind: z.literal('rule'), text: ruleField, remove }),
])
export type ConventionEdit = z.input<typeof conventionEditSchema>
type ParsedEdit = z.output<typeof conventionEditSchema>
type EditError = { index: number; field: string; message: string }
export type ConventionEditResult =
  | { ok: true; doc: VaultConventions }
  | { ok: false; errors: EditError[] }
type DescriptionEdit = { meaning?: string; aliases?: string[]; remove?: true }

function editEntry<T extends { meaning?: string; aliases?: string[] }>(
  entries: T[],
  matches: (entry: T) => boolean,
  edit: DescriptionEdit,
  create: () => NoInfer<T>,
): T | undefined {
  const index = entries.findIndex(matches)
  if (edit.remove) {
    if (index !== -1) entries.splice(index, 1)
    return
  }
  const entry = entries[index] ?? create()
  if (index === -1) entries.push(entry)
  if (edit.meaning !== undefined)
    entry.meaning = edit.meaning.trim() ? edit.meaning : undefined
  if (edit.aliases !== undefined)
    entry.aliases = edit.aliases.length ? edit.aliases : undefined
  return entry
}

function pruneProperties(
  properties: ConventionProperty[],
): ConventionProperty[] {
  for (const prop of properties) {
    prop.values = prop.values?.filter(hasDescription)
    if (!prop.values?.length) delete prop.values
  }
  return properties.filter(
    (prop) => hasDescription(prop) || prop.values?.length,
  )
}

function applyProperty(
  doc: VaultConventions,
  edit: Extract<ParsedEdit, { kind: 'property' }>,
) {
  const folder = edit.folder
  let properties = doc.properties
  if (folder !== undefined) {
    const found = editEntry(
      doc.folders,
      (item) => folderKey(item.path) === folder,
      {},
      () => ({ path: folder }),
    )
    if (!found) return
    properties = found.properties ??= []
  }
  const property = editEntry(
    properties,
    (item) => propertyKey(item.key) === propertyKey(edit.key),
    edit,
    () => ({ key: edit.key }),
  )
  if (!property || edit.values === undefined) return
  const values: ConventionValue[] = (property.values ??= [])
  for (const value of edit.values) {
    editEntry(
      values,
      (item) => item.value === value.value,
      value,
      () => ({ value: value.value }),
    )
  }
}

function applyEdit(doc: VaultConventions, edit: ParsedEdit) {
  switch (edit.kind) {
    case 'folder':
      editEntry(
        doc.folders,
        (item) => folderKey(item.path) === edit.path,
        edit,
        () => ({ path: edit.path }),
      )
      break
    case 'property':
      applyProperty(doc, edit)
      break
    case 'tag':
      editEntry(
        doc.tags,
        (item) => tagKey(item.tag) === edit.tag.toLowerCase(),
        edit,
        () => ({ tag: edit.tag }),
      )
      break
    case 'rule':
      if (edit.remove)
        doc.rules = doc.rules.filter((rule) => rule !== edit.text)
      else if (!doc.rules.includes(edit.text)) doc.rules.push(edit.text)
      break
  }
}

function prune(doc: VaultConventions) {
  doc.properties = pruneProperties(doc.properties)
  for (const folder of doc.folders) {
    if (folder.properties)
      folder.properties = pruneProperties(folder.properties)
    if (!folder.properties?.length) delete folder.properties
  }
  doc.folders = doc.folders.filter(
    (folder) => hasDescription(folder) || folder.properties?.length,
  )
  doc.tags = doc.tags.filter(hasDescription)
}

function resultError(
  doc: VaultConventions,
  edits: ParsedEdit[],
  issue: z.ZodIssue,
): EditError {
  const [section, slot, field, nestedSlot] = issue.path
  const position = typeof slot === 'number' ? slot : undefined
  const limit =
    issue.code === 'too_big' && issue.origin === 'array'
      ? Number(issue.maximum)
      : undefined
  const folderEntry =
    section === 'folders' ? doc.folders[position ?? limit ?? -1] : undefined
  const folder = folderEntry?.path
  const propIndex = section === 'folders' ? nestedSlot : position
  const prop = (
    section === 'folders' ? folderEntry?.properties : doc.properties
  )?.[typeof propIndex === 'number' ? propIndex : (limit ?? -1)]
  const excessValue =
    issue.path.at(-1) === 'values'
      ? prop?.values?.[limit ?? -1]?.value
      : undefined
  const rule = doc.rules[position ?? limit ?? -1]
  const tag = doc.tags[position ?? limit ?? -1]?.tag
  const matches = (edit: ParsedEdit) => {
    if (edit.remove) return false
    if (section === 'rules') return edit.kind === 'rule' && edit.text === rule
    if (section === 'tags')
      return (
        edit.kind === 'tag' &&
        tag !== undefined &&
        tagKey(edit.tag) === tagKey(tag)
      )
    if (section === 'folders' && field !== 'properties') {
      return edit.kind === 'folder'
        ? edit.path === folder
        : edit.kind === 'property' &&
            folder !== undefined &&
            edit.folder === folder
    }
    return (
      edit.kind === 'property' &&
      edit.folder === folder &&
      (prop === undefined || propertyKey(edit.key) === propertyKey(prop.key)) &&
      (excessValue === undefined ||
        !!edit.values?.some(
          (value) => !value.remove && value.value === excessValue,
        ))
    )
  }
  return {
    index: edits.map(matches).lastIndexOf(true),
    field: issue.path.length ? issue.path.join('.') : 'document',
    message: issue.message,
  }
}

export function applyConventionEdits(
  doc: VaultConventions | null,
  edits: readonly ConventionEdit[],
): ConventionEditResult {
  if (edits.length > CONVENTIONS_LIMITS.edits) {
    return {
      ok: false,
      errors: [
        {
          index: CONVENTIONS_LIMITS.edits,
          field: 'edits',
          message: 'Pass at most 60 edits at a time',
        },
      ],
    }
  }
  const errors: EditError[] = []
  const parsedEdits: ParsedEdit[] = []
  edits.forEach((edit, index) => {
    const parsed = conventionEditSchema.safeParse(edit)
    if (parsed.success) parsedEdits.push(parsed.data)
    else
      for (const issue of parsed.error.issues) {
        errors.push({
          index,
          field: issue.path.join('.') || 'edit',
          message: issue.message,
        })
      }
  })
  if (errors.length) return { ok: false, errors }
  const next: VaultConventions = doc
    ? structuredClone(doc)
    : {
        version: 1,
        folders: [],
        properties: [],
        tags: [],
        rules: [],
      }
  for (const edit of parsedEdits) applyEdit(next, edit)
  prune(next)
  const result = vaultConventionsSchema.safeParse(next)
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((issue) =>
        resultError(next, parsedEdits, issue),
      ),
    }
  }
  try {
    serializeVaultConventions(result.data)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return {
      ok: false,
      errors: [
        { index: edits.length - 1, field: 'document', message: error.message },
      ],
    }
  }
  return { ok: true, doc: result.data }
}
