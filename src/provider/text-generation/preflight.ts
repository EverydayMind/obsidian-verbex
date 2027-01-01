import type { App } from 'obsidian'

import type {
  TextGenerationErrorCode,
  TextGenerationResult,
} from '../../../contracts/text-generation-v1'
import type { TextGenerationApprovalRequest } from '../../components/modals/TextGenerationApprovalModal'
import { t } from '../../i18n'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import {
  type ResolvedTextGenerationConnection,
  resolveTextGenerationConnection,
} from './connection'
import type { ValidatedTextGenerationRequest } from './request'
import { isValidVaultFilePath } from './requestHelpers'
import { schemaUse } from './wireFormat'

export type ReadyTextGenerationConnection = Extract<
  ResolvedTextGenerationConnection,
  { available: true }
>

export function failResult(
  requestId: string,
  code: TextGenerationErrorCode,
  message: string,
): TextGenerationResult {
  return { ok: false, requestId, code, message }
}

/** A note can be renamed, moved or deleted while the person decides. */
export function sourcesExist(
  app: App,
  request: ValidatedTextGenerationRequest,
): boolean {
  return request.sourcePaths.every((path) => isValidVaultFilePath(app, path))
}

export async function checkConnectionAndPrivacy(
  app: App,
  settings: VerbexSettings,
  request: ValidatedTextGenerationRequest,
  isCancelled: () => boolean,
): Promise<
  | { ok: true; connection: ReadyTextGenerationConnection }
  | { ok: false; result: TextGenerationResult }
> {
  const resolved = await resolveTextGenerationConnection(settings)
  if (isCancelled()) {
    return {
      ok: false,
      result: failResult(
        request.requestId,
        'CANCELLED',
        t('ui.textGeneration.errors.cancelled'),
      ),
    }
  }
  if (!resolved.available) {
    return {
      ok: false,
      result: failResult(
        request.requestId,
        'NOT_CONNECTED',
        resolved.description.reason
          ? resolved.description.reason
          : t('ui.textGeneration.errors.notConnected'),
      ),
    }
  }
  if (
    resolved.description.connectionFingerprint !== request.connectionFingerprint
  ) {
    return {
      ok: false,
      result: failResult(
        request.requestId,
        'CONNECTION_CHANGED',
        t('ui.textGeneration.errors.connectionChanged'),
      ),
    }
  }
  if (request.sourcePaths.some((path) => isAiPrivatePath(path))) {
    return {
      ok: false,
      result: failResult(
        request.requestId,
        'PRIVACY_BLOCKED',
        t('ui.textGeneration.errors.privacyBlocked'),
      ),
    }
  }
  if (!sourcesExist(app, request)) {
    return {
      ok: false,
      result: failResult(
        request.requestId,
        'INVALID_REQUEST',
        t('ui.textGeneration.errors.sourceMoved'),
      ),
    }
  }
  return { ok: true, connection: resolved }
}

export function buildApprovalRequest(
  request: ValidatedTextGenerationRequest,
  connection: ReadyTextGenerationConnection,
  maxOutputTokens: number,
): TextGenerationApprovalRequest {
  return {
    callerPluginId: request.callerPluginId,
    callerPluginName: request.callerPluginName,
    modelName: connection.modelName,
    providerLabel: connection.providerLabel,
    location: connection.location,
    ...(request.systemPrompt !== undefined
      ? { systemPrompt: request.systemPrompt }
      : {}),
    userPrompt: request.userPrompt,
    ...(request.responseFormat !== undefined
      ? { responseFormat: request.responseFormat }
      : {}),
    schemaUse: connection.jsonSchema
      ? schemaUse(request.responseFormat)
      : 'not-sent',
    sourcePaths: request.sourcePaths,
    // The service of the ChatGPT plan takes no limit.
    ...(connection.provider.type !== 'chatgpt' ? { maxOutputTokens } : {}),
  }
}
