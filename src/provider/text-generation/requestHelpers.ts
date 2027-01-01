import type { App } from 'obsidian'

import {
  TEXT_GENERATION_LIMITS,
  type TextGenerationFormat,
} from '../../../contracts/text-generation-v1'
import {
  type CopyLimits,
  copyJson,
  readDataMember,
} from '../interop/descriptorReader'
import { listEnabledPluginInstances } from '../interop/discovery'

const FORMAT_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/
const DRIVE_PREFIX_RE = /^[A-Za-z]:/
const SCHEMA_COPY_LIMITS: CopyLimits = {
  maxDepth: 32,
  maxNodes: 30_000,
  maxBytes: 512 * 1024,
}

export function readOwnData(
  target: object,
  key: string | number,
): { ok: true; present: boolean; value: unknown } | { ok: false } {
  const descriptor = Object.getOwnPropertyDescriptor(target, key)
  if (!descriptor) return { ok: true, present: false, value: undefined }
  if (!('value' in descriptor)) return { ok: false }
  return { ok: true, present: true, value: descriptor.value }
}

/** Reads a valid own-data requestId without throwing on untrusted inputs. */
export function readSafeRequestId(raw: unknown): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ''
  try {
    const field = readOwnData(raw, 'requestId')
    if (!field.ok || !field.present || typeof field.value !== 'string')
      return ''
    if (
      field.value.trim().length === 0 ||
      field.value.length > TEXT_GENERATION_LIMITS.requestIdChars
    ) {
      return ''
    }
    return field.value
  } catch {
    return ''
  }
}

export function isAbortSignalLike(value: unknown): value is AbortSignal {
  if (value === undefined) return true
  // Not instanceof: a popout window has its own AbortSignal.
  if (Object.prototype.toString.call(value) !== '[object AbortSignal]')
    return false
  const candidate = value as Partial<AbortSignal>
  return (
    typeof candidate.aborted === 'boolean' &&
    typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function'
  )
}

export function findEnabledCaller(
  app: App,
  callerPluginId: string,
): { id: string; name: string } | null {
  const match = listEnabledPluginInstances(app).find(
    (plugin) => plugin.id === callerPluginId,
  )
  if (!match) return null
  let name = match.id
  try {
    const manifest = readDataMember(match.instance, 'manifest')
    const declared =
      manifest && typeof manifest === 'object'
        ? readDataMember(manifest, 'name')
        : undefined
    if (typeof declared === 'string') {
      const cleaned = declared
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (cleaned) name = cleaned
    }
  } catch {
    // Fall back to the plugin id if manifest.name is an accessor or unreadable.
  }
  return { id: match.id, name }
}

export function isValidVaultFilePath(app: App, path: string): boolean {
  if (path.length === 0 || path.includes('\0')) return false
  if (
    path.startsWith('/') ||
    path.startsWith('\\') ||
    DRIVE_PREFIX_RE.test(path)
  ) {
    return false
  }
  const segments = path.split(/[\\/]/)
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return false
  }
  const found: unknown = app.vault.getAbstractFileByPath(path)
  if (!found) return false
  if (
    typeof found === 'object' &&
    Array.isArray((found as { children?: unknown }).children)
  ) {
    return false
  }
  return true
}

export function parseSourcePaths(raw: unknown, app: App): string[] | null {
  if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype)
    return null
  const length = raw.length
  if (length > TEXT_GENERATION_LIMITS.sourcePaths) return null
  const paths: string[] = []
  for (let i = 0; i < length; i++) {
    const entry = readOwnData(raw, i)
    if (!entry.ok || !entry.present || typeof entry.value !== 'string')
      return null
    if (!isValidVaultFilePath(app, entry.value)) return null
    paths.push(entry.value)
  }
  return paths
}

export function parseResponseFormat(raw: unknown): TextGenerationFormat | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const typeField = readOwnData(raw, 'type')
  if (!typeField.ok || !typeField.present) return null
  if (typeField.value === 'text') return { type: 'text' }
  if (typeField.value !== 'json_schema') return null

  const nameField = readOwnData(raw, 'name')
  if (
    !nameField.ok ||
    !nameField.present ||
    typeof nameField.value !== 'string' ||
    !FORMAT_NAME_RE.test(nameField.value)
  ) {
    return null
  }
  const schemaField = readOwnData(raw, 'schema')
  if (
    !schemaField.ok ||
    !schemaField.present ||
    !schemaField.value ||
    typeof schemaField.value !== 'object' ||
    Array.isArray(schemaField.value)
  ) {
    return null
  }
  const copied = copyJson(schemaField.value, SCHEMA_COPY_LIMITS)
  if (!copied || typeof copied !== 'object' || Array.isArray(copied))
    return null
  if (JSON.stringify(copied).length > TEXT_GENERATION_LIMITS.schemaChars) {
    return null
  }
  return {
    type: 'json_schema',
    name: nameField.value,
    schema: copied,
  }
}
