import type {
  TextGenerationErrorCode,
  TextGenerationResult,
} from '../../../contracts/text-generation-v1'
import { gatedChatStep } from '../../core/llm/budgetGate'
import { resolveContextWindow } from '../../core/llm/contextWindow'
import { t } from '../../i18n'
import { asVaultPath } from '../../security/aiPrivatePaths'
import type { DisclosureContext } from '../../security/promptInjectionBoundary'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import type { RequestMessage } from '../../types/llm/request'
import { tokenCountPlainText } from '../../utils/llm/token'

import type { ResolvedTextGenerationConnection } from './connection'
import { type TextGenerationErrorMapping, mapSendError } from './errors'
import type { ValidatedTextGenerationRequest } from './request'
import { wireFormat } from './wireFormat'
import {
  buildApprovedMessages,
  createWireGuard,
  resolveEffectiveMaxOutputTokens,
} from './wireGuard'

export { buildApprovedMessages, resolveEffectiveMaxOutputTokens }

type ReadyConnection = Extract<
  ResolvedTextGenerationConnection,
  { available: true }
>

let disclosureSequence = 0

export type SendTextGenerationParams = {
  request: ValidatedTextGenerationRequest
  connection: ReadyConnection
  settingsSnapshot: VerbexSettings
  approvedMessages: readonly RequestMessage[]
  maxTokens: number
  getCurrentSettings: () => VerbexSettings
  sourcesExist: () => boolean
  isDisposed: () => boolean
  signal: AbortSignal
}

export async function sendTextGenerationRequest(
  params: SendTextGenerationParams,
): Promise<TextGenerationResult> {
  const {
    request,
    connection,
    settingsSnapshot,
    approvedMessages,
    maxTokens,
    getCurrentSettings,
    sourcesExist,
    isDisposed,
    signal,
  } = params
  const fail = (
    code: TextGenerationErrorCode,
    message: string,
  ): TextGenerationResult => ({
    ok: false,
    requestId: request.requestId,
    code,
    message,
  })

  const responseFormat = connection.jsonSchema
    ? wireFormat(request.responseFormat)
    : undefined

  let guardFailure: TextGenerationErrorMapping | undefined
  try {
    const schemaTokens = responseFormat
      ? await tokenCountPlainText(JSON.stringify(responseFormat))
      : 0
    if (isDisposed() || signal.aborted) {
      return fail('CANCELLED', t('ui.textGeneration.errors.cancelled'))
    }
    const inputBudget =
      resolveContextWindow(connection.model) - maxTokens - schemaTokens
    if (inputBudget < 1) {
      return fail('INPUT_TOO_LONG', t('ui.textGeneration.errors.inputTooLong'))
    }

    const seq = ++disclosureSequence
    const envelopeContent = JSON.stringify(approvedMessages)
    const disclosureContext: DisclosureContext = {
      runId: `text-generation:${seq}`,
      turnId: `turn:${seq}`,
      providerConfigHash: connection.description.connectionFingerprint,
      segments: [
        {
          level: 'content',
          origins: ['text-generation-v1', `plugin:${request.callerPluginId}`],
          canonicalVaultPaths: request.sourcePaths.map(asVaultPath),
          measuredBytes: new TextEncoder().encode(envelopeContent).byteLength,
          content: envelopeContent,
        },
      ],
    }

    const step = await gatedChatStep({
      settings: settingsSnapshot,
      stepModel: connection.model.id,
      requiredBlocks: structuredClone([...approvedMessages]),
      overflowStrategy: 'fail',
      maxTokens,
      inputBudget,
      ...(responseFormat ? { responseFormat } : {}),
      retry: { numOfAttempts: 1 },
      onTextUpdate: () => {},
      preserveResponseText: true,
      disclosureContext,
      options: { signal },
      onWireMessages: createWireGuard({
        approvedMessages,
        expectedMaterial: connection.material,
        sourcePaths: request.sourcePaths,
        getCurrentSettings,
        sourcesExist,
        isDisposed,
        signal,
        onFailure: (failure) => {
          guardFailure = failure
        },
      }),
    })

    if (isDisposed() || signal.aborted) {
      return fail('CANCELLED', t('ui.textGeneration.errors.cancelled'))
    }
    if (
      step.text.length === 0 &&
      (step.providerError || step.finishReason === 'error')
    ) {
      return fail('FAILED', t('ui.textGeneration.errors.failed'))
    }
    const finishReason =
      step.finishReason === 'stop'
        ? 'stop'
        : step.finishReason === 'length'
          ? 'length'
          : 'other'
    return {
      ok: true,
      requestId: request.requestId,
      text: step.text,
      finishReason,
      modelName: connection.description.modelName,
      usage: {
        inputTokens: step.usage.prompt_tokens,
        outputTokens: step.usage.completion_tokens,
        estimated: step.usageEstimated,
      },
    }
  } catch (error) {
    if (guardFailure) return fail(guardFailure.code, guardFailure.message)
    if (isDisposed() || signal.aborted) {
      return fail('CANCELLED', t('ui.textGeneration.errors.cancelled'))
    }
    const mapped = mapSendError(error)
    return fail(mapped.code, mapped.message)
  }
}
