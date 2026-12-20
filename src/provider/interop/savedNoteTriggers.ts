import {
  META_SAVED_NOTE_TRIGGERS,
  SAVED_NOTE_TRIGGER_LIMITS,
} from '../../../contracts/agentinterop/saved-note-hint-v1/protocol'

import type { JsonObject, ToolEffect } from './protocol'

export function parseSavedNoteTriggers(
  meta: JsonObject,
  effect: ToolEffect,
  schema: JsonObject,
  label: string,
): readonly string[] | undefined {
  const value = meta[META_SAVED_NOTE_TRIGGERS]
  if (value === undefined) return undefined
  const { maxTriggers, minTriggerChars, maxTriggerChars } =
    SAVED_NOTE_TRIGGER_LIMITS
  const properties = schema.properties
  const path =
    properties && typeof properties === 'object' && !Array.isArray(properties)
      ? properties.path
      : undefined
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > maxTriggers ||
    value.some(
      (item) =>
        typeof item !== 'string' ||
        item.length < minTriggerChars ||
        item.length > maxTriggerChars ||
        Array.from(item).some(
          (character) =>
            character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        ),
    ) ||
    new Set(value).size !== value.length ||
    effect !== 'read' ||
    !path ||
    typeof path !== 'object' ||
    Array.isArray(path) ||
    path.type !== 'string' ||
    !Array.isArray(schema.required) ||
    !schema.required.includes('path')
  )
    throw new Error(
      `${label}: savedNoteTriggers require unique short strings and a read tool with required string path`,
    )
  return value as string[]
}

/** The descriptor field, absent when the key is absent (digest-neutral). */
export function savedNoteTriggerField(
  meta: JsonObject,
  effect: ToolEffect,
  schema: JsonObject,
  label: string,
): { savedNoteTriggers?: readonly string[] } {
  const value = parseSavedNoteTriggers(meta, effect, schema, label)
  return value ? { savedNoteTriggers: value } : {}
}
