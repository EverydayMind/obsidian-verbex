import type { App } from 'obsidian'

import type {
  TextGenerationDescription,
  TextGenerationProviderV1,
  TextGenerationRequest,
  TextGenerationResult,
} from '../../../contracts/text-generation-v1'
import {
  type TextGenerationApprovalDecision,
  type TextGenerationApprovalRequest,
  requestTextGenerationApproval,
} from '../../components/modals/TextGenerationApprovalModal'
import { t } from '../../i18n'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import {
  resolveTextGenerationConnection,
  unavailableDescription,
} from './connection'
import {
  buildApprovalRequest,
  checkConnectionAndPrivacy,
  failResult,
  sourcesExist,
} from './preflight'
import { parseTextGenerationRequest, readSafeRequestId } from './request'
import {
  buildApprovedMessages,
  resolveEffectiveMaxOutputTokens,
  sendTextGenerationRequest,
} from './send'

export type TextGenerationProviderDeps = {
  app: App
  getSettings: () => VerbexSettings
  requestApproval?: (
    request: TextGenerationApprovalRequest,
    signal: AbortSignal,
  ) => Promise<TextGenerationApprovalDecision>
}

export type TextGenerationProviderHandle = {
  provider: TextGenerationProviderV1
  dispose: () => void
}

export function createTextGenerationProvider(
  deps: TextGenerationProviderDeps,
): TextGenerationProviderHandle {
  const approve =
    deps.requestApproval ??
    ((request, signal) =>
      requestTextGenerationApproval(deps.app, request, signal))
  let disposed = false
  let activeController: AbortController | null = null

  const dispose = (): void => {
    disposed = true
    activeController?.abort(new DOMException('Provider unloaded', 'AbortError'))
  }

  const describe = async (): Promise<TextGenerationDescription> => {
    if (disposed) {
      return unavailableDescription(t('ui.textGeneration.errors.cancelled'))
    }
    try {
      return (await resolveTextGenerationConnection(deps.getSettings()))
        .description
    } catch {
      return unavailableDescription(t('ui.textGeneration.errors.failed'))
    }
  }

  const generateText = async (
    rawRequest: TextGenerationRequest,
    signal?: AbortSignal,
  ): Promise<TextGenerationResult> => {
    const cancel = (id: string) =>
      failResult(id, 'CANCELLED', t('ui.textGeneration.errors.cancelled'))

    if (disposed) return cancel(readSafeRequestId(rawRequest))
    const parsed = parseTextGenerationRequest(rawRequest, signal, deps.app)
    if (!parsed.ok) {
      return failResult(
        parsed.requestId,
        'INVALID_REQUEST',
        t('ui.textGeneration.errors.invalidRequest'),
      )
    }
    const { request } = parsed
    if (activeController !== null) {
      return failResult(
        request.requestId,
        'BUSY',
        t('ui.textGeneration.errors.busy'),
      )
    }

    // Acquire concurrency lock synchronously before the first await.
    const controller = new AbortController()
    activeController = controller
    const onCallerAbort = () => controller.abort(signal?.reason)

    try {
      if (signal?.aborted) onCallerAbort()
      else signal?.addEventListener('abort', onCallerAbort, { once: true })
      const initialSettings = deps.getSettings()
      const pre = await checkConnectionAndPrivacy(
        deps.app,
        initialSettings,
        request,
        () => disposed,
      )
      if (!pre.ok) return pre.result
      if (disposed || controller.signal.aborted)
        return cancel(request.requestId)

      const approvedMessages = buildApprovedMessages(request)
      const approvedMaxTokens = resolveEffectiveMaxOutputTokens(
        pre.connection.model,
        initialSettings,
        request.maxOutputTokens,
      )
      const decision = await approve(
        buildApprovalRequest(request, pre.connection, approvedMaxTokens),
        controller.signal,
      )
      if (disposed || controller.signal.aborted)
        return cancel(request.requestId)
      if (decision !== 'allow') {
        return failResult(
          request.requestId,
          'DECLINED',
          t('ui.textGeneration.errors.declined'),
        )
      }

      const currentSettings = deps.getSettings()
      const post = await checkConnectionAndPrivacy(
        deps.app,
        currentSettings,
        request,
        () => disposed || controller.signal.aborted,
      )
      if (!post.ok) return post.result

      const settingsSnapshot = structuredClone(currentSettings)
      const maxTokens = Math.min(
        approvedMaxTokens,
        resolveEffectiveMaxOutputTokens(
          post.connection.model,
          settingsSnapshot,
          request.maxOutputTokens,
        ),
      )
      return await sendTextGenerationRequest({
        request,
        connection: post.connection,
        settingsSnapshot,
        approvedMessages,
        maxTokens,
        getCurrentSettings: deps.getSettings,
        sourcesExist: () => sourcesExist(deps.app, request),
        isDisposed: () => disposed,
        signal: controller.signal,
      })
    } catch {
      return disposed || controller.signal.aborted
        ? cancel(request.requestId)
        : failResult(
            request.requestId,
            'FAILED',
            t('ui.textGeneration.errors.failed'),
          )
    } finally {
      // The lock first: the signal belongs to the caller and may throw.
      if (activeController === controller) activeController = null
      try {
        signal?.removeEventListener('abort', onCallerAbort)
      } catch {
        // Nothing of this request is left to cancel.
      }
    }
  }

  return {
    provider: {
      protocol: 'obsidian-text-generation',
      protocolVersion: 1,
      describe,
      generateText,
    },
    dispose,
  }
}
