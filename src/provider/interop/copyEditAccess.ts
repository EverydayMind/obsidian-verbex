import { EDITOR } from './decompositionEditResult'
import type { HostContext } from './editorActions'
import type { NativeHostOptions } from './hostOptions'
import {
  type JsonObject,
  type JsonValue,
  type ToolDescriptor,
  nativeToolName,
} from './protocol'

const COPY_EDIT_TOOLS = [
  'edit_paragraphs',
  'replace_text',
  'rewrite_paragraphs',
  'update_table',
  'fill_fields',
]

export function copyEditTools(tools: readonly ToolDescriptor[] = []) {
  const find = (name: string) => tools.find((tool) => tool.name === name)
  const create = find('create_document')
  const read = find('read_document')
  const check = find('check_before_save')
  const save = find('save_document')
  const edits = COPY_EDIT_TOOLS.flatMap((name) => find(name) ?? [])
  const plan = find('plan_edits')
  const leftovers = find('template_leftovers')
  if (create && read && check && save && (edits.length || plan))
    return {
      create,
      save,
      required: [create, read, check, save],
      edits,
      plan,
      leftovers,
    }
}

function operationFacts(schema: JsonObject): JsonObject {
  let value: JsonValue | undefined = schema
  for (const key of [
    'properties',
    'operations',
    'items',
    'properties',
    'op',
    'enum',
  ]) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    value = value[key]
  }
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? { operations: [...value] }
    : {}
}

export function copyEditAccess(
  tools: NonNullable<ReturnType<typeof copyEditTools>>,
  host: HostContext,
  options: NativeHostOptions,
  exposed: readonly string[],
) {
  const status = ({ name, effect }: ToolDescriptor) => {
    const tool = nativeToolName(EDITOR, name)
    const reason = !host.isCurrent(EDITOR, name)
      ? 'not_current'
      : effect === 'session' && !options.sessionEffects
        ? 'session_effects_disabled'
        : undefined
    return {
      tool,
      exposed: exposed.includes(tool),
      ...(reason ? { reason } : {}),
    }
  }
  const edits = tools.edits.map(status)
  const plan = tools.plan && {
    ...status(tools.plan),
    ...operationFacts(tools.plan.inputSchema),
  }
  const current = (plan ? [...edits, plan] : edits).filter(
    (edit) => edit.reason !== 'not_current',
  )
  const callable = (edit: ReturnType<typeof status>) =>
    !edit.reason && edit.exposed
  const facts: JsonObject = {
    individualEdits: edits.filter(callable).map((edit) => edit.tool),
  }
  if (plan) facts.plan = plan
  if (tools.leftovers) facts.leftovers = status(tools.leftovers)
  return {
    sessionDisabled: current.length > 0 && current.every((edit) => edit.reason),
    available:
      current.some(callable) &&
      tools.required.every(
        ({ name }) =>
          host.isCurrent(EDITOR, name) &&
          exposed.includes(nativeToolName(EDITOR, name)),
      ),
    facts,
  }
}
