import type { App } from 'obsidian'

import {
  TEXT_GENERATION_LIMITS,
  type TextGenerationFormat,
  type TextGenerationRequest,
} from '../../../contracts/text-generation-v1'
import { wellFormed } from '../../security/wellFormedText'
import { deepFreeze } from '../interop/descriptorReader'

import {
  findEnabledCaller,
  isAbortSignalLike,
  parseResponseFormat,
  parseSourcePaths,
  readOwnData,
  readSafeRequestId,
} from './requestHelpers'

export { readSafeRequestId }

export type ValidatedTextGenerationRequest = TextGenerationRequest & {
  readonly callerPluginName: string
}

export type ParsedTextGenerationRequest =
  | { ok: true; request: ValidatedTextGenerationRequest }
  | { ok: false; requestId: string }

/** Validates untrusted caller input using own data properties only; never throws. */
export function parseTextGenerationRequest(
  raw: unknown,
  signal: unknown,
  app: App,
): ParsedTextGenerationRequest {
  let requestId = ''
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, requestId }
    }
    requestId = readSafeRequestId(raw)
    if (!requestId) return { ok: false, requestId: '' }
    if (!isAbortSignalLike(signal)) return { ok: false, requestId }

    const callerField = readOwnData(raw, 'callerPluginId')
    if (
      !callerField.ok ||
      !callerField.present ||
      typeof callerField.value !== 'string' ||
      callerField.value.trim().length === 0
    ) {
      return { ok: false, requestId }
    }
    const caller = findEnabledCaller(app, callerField.value)
    if (!caller) return { ok: false, requestId }

    const fpField = readOwnData(raw, 'connectionFingerprint')
    if (
      !fpField.ok ||
      !fpField.present ||
      typeof fpField.value !== 'string' ||
      fpField.value.trim().length === 0
    ) {
      return { ok: false, requestId }
    }

    const systemField = readOwnData(raw, 'systemPrompt')
    if (!systemField.ok) return { ok: false, requestId }
    let systemPrompt: string | undefined
    if (systemField.present && systemField.value !== undefined) {
      if (typeof systemField.value !== 'string') return { ok: false, requestId }
      // Blank instructions never reach a model, so the dialog shows none.
      if (systemField.value.trim()) systemPrompt = wellFormed(systemField.value)
    }

    const userField = readOwnData(raw, 'userPrompt')
    if (
      !userField.ok ||
      !userField.present ||
      typeof userField.value !== 'string' ||
      userField.value.trim().length === 0
    ) {
      return { ok: false, requestId }
    }
    const systemChars =
      typeof systemField.value === 'string' ? systemField.value.length : 0
    if (
      systemChars + userField.value.length >
      TEXT_GENERATION_LIMITS.promptChars
    ) {
      return { ok: false, requestId }
    }
    const userPrompt = wellFormed(userField.value)

    const pathsField = readOwnData(raw, 'sourcePaths')
    if (!pathsField.ok || !pathsField.present) return { ok: false, requestId }
    const sourcePaths = parseSourcePaths(pathsField.value, app)
    if (!sourcePaths) return { ok: false, requestId }

    const formatField = readOwnData(raw, 'responseFormat')
    if (!formatField.ok) return { ok: false, requestId }
    let responseFormat: TextGenerationFormat | undefined
    if (formatField.present && formatField.value !== undefined) {
      const parsed = parseResponseFormat(formatField.value)
      if (!parsed) return { ok: false, requestId }
      responseFormat = parsed
    }

    const maxField = readOwnData(raw, 'maxOutputTokens')
    if (!maxField.ok) return { ok: false, requestId }
    let maxOutputTokens: number | undefined
    if (maxField.present && maxField.value !== undefined) {
      if (
        typeof maxField.value !== 'number' ||
        !Number.isSafeInteger(maxField.value) ||
        maxField.value < 1
      ) {
        return { ok: false, requestId }
      }
      maxOutputTokens = maxField.value
    }

    const validated: ValidatedTextGenerationRequest = {
      requestId,
      callerPluginId: caller.id,
      callerPluginName: caller.name,
      connectionFingerprint: fpField.value,
      ...(systemPrompt !== undefined ? { systemPrompt } : {}),
      userPrompt,
      sourcePaths,
      ...(responseFormat !== undefined ? { responseFormat } : {}),
      ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
    }
    return { ok: true, request: deepFreeze(validated) }
  } catch {
    return { ok: false, requestId }
  }
}
