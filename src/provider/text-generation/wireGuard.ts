import type {
  TextGenerationErrorCode,
  TextGenerationRequest,
} from '../../../contracts/text-generation-v1'
import { resolveOutputBudget } from '../../core/llm/contextWindow'
import { t } from '../../i18n'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import type { ChatModel } from '../../types/chat-model.types'
import type { RequestMessage } from '../../types/llm/request'

import { resolveTextGenerationConnectionSync } from './connection'
import type { TextGenerationErrorMapping } from './errors'

export function resolveEffectiveMaxOutputTokens(
  model: ChatModel,
  settings: VerbexSettings,
  requested?: number,
): number {
  const outputBudget = resolveOutputBudget(
    model,
    settings.verbex.context.reservedOutputTokens,
  )
  const modelCeiling =
    model.maxOutputTokens !== undefined
      ? Math.min(model.maxOutputTokens, outputBudget)
      : outputBudget
  return requested !== undefined
    ? Math.min(requested, modelCeiling)
    : modelCeiling
}

export function buildApprovedMessages(
  request: Pick<TextGenerationRequest, 'systemPrompt' | 'userPrompt'>,
): RequestMessage[] {
  const messages: RequestMessage[] = []
  if (request.systemPrompt) {
    messages.push({ role: 'system', content: request.systemPrompt })
  }
  messages.push({ role: 'user', content: request.userPrompt })
  return messages
}

function wireMessagesMatch(
  wire: readonly RequestMessage[],
  approved: readonly RequestMessage[],
): boolean {
  if (wire.length !== approved.length) return false
  for (let i = 0; i < approved.length; i++) {
    const a = approved[i]
    const w = wire[i]
    if (w.role !== a.role || typeof w.content !== 'string') return false
    if (w.content !== a.content) return false
    if (!Object.keys(w).every((key) => key === 'role' || key === 'content')) {
      return false
    }
  }
  return true
}

export type WireGuardInput = {
  approvedMessages: readonly RequestMessage[]
  expectedMaterial: string
  sourcePaths: readonly string[]
  getCurrentSettings: () => VerbexSettings
  sourcesExist: () => boolean
  isDisposed: () => boolean
  signal: AbortSignal
  onFailure: (failure: TextGenerationErrorMapping) => void
}

/** Re-verifies exact wire messages, connection, privacy, and unload right before send. */
export function createWireGuard(
  input: WireGuardInput,
): (wireMessages: RequestMessage[]) => void {
  const reject = (code: TextGenerationErrorCode, message: string): never => {
    input.onFailure({ code, message })
    throw new DOMException(code, 'AbortError')
  }

  return (wireMessages: RequestMessage[]): void => {
    if (input.isDisposed() || input.signal.aborted) {
      reject('CANCELLED', t('ui.textGeneration.errors.cancelled'))
    }
    if (!wireMessagesMatch(wireMessages, input.approvedMessages)) {
      reject('FAILED', t('ui.textGeneration.errors.failed'))
    }
    const now = resolveTextGenerationConnectionSync(input.getCurrentSettings())
    if (!now.available) {
      reject(
        'NOT_CONNECTED',
        now.reason || t('ui.textGeneration.errors.notConnected'),
      )
    } else if (now.material !== input.expectedMaterial) {
      reject(
        'CONNECTION_CHANGED',
        t('ui.textGeneration.errors.connectionChanged'),
      )
    }
    if (input.sourcePaths.some((path) => isAiPrivatePath(path))) {
      reject('PRIVACY_BLOCKED', t('ui.textGeneration.errors.privacyBlocked'))
    }
    if (!input.sourcesExist()) {
      reject('INVALID_REQUEST', t('ui.textGeneration.errors.sourceMoved'))
    }
  }
}
