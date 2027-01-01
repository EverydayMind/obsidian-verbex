import type { TextGenerationDescription } from '../../../contracts/text-generation-v1'
import {
  PROVIDER_DEFAULT_BASE_URLS,
  PROVIDER_TYPES_INFO,
} from '../../constants'
import { chatGptPlanAccess } from '../../core/llm/chatgpt/chatGptAccess'
import {
  checkChatModelReadiness,
  formatChatModelReadinessMessage,
} from '../../core/llm/modelReadiness'
import { resolveChatModelId } from '../../core/llm/modelSelection'
import { resolveOpenAIApiMode } from '../../core/llm/openAIRequestPolicy'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import type { ChatModel } from '../../types/chat-model.types'
import type { LLMProvider, LLMProviderType } from '../../types/provider.types'
import { sha256Hex } from '../../utils/hash'

import {
  type TextGenerationLocation,
  classifyAddressLocation,
  normalizeAddress,
} from './location'

export { classifyAddressLocation, type TextGenerationLocation }

const JSON_SCHEMA_PROVIDERS: ReadonlySet<LLMProviderType> = new Set([
  'openai',
  'openrouter',
  'chatgpt',
])

export type SyncConnectionSnapshot =
  | { available: false; reason: string }
  | {
      available: true
      model: ChatModel
      provider: LLMProvider
      modelName: string
      providerLabel: string
      location: TextGenerationLocation
      jsonSchema: boolean
      /** What the fingerprint is made of. Stays in this process. */
      material: string
    }

export type ResolvedTextGenerationConnection =
  | { available: false; description: TextGenerationDescription }
  | (Extract<SyncConnectionSnapshot, { available: true }> & {
      description: TextGenerationDescription
    })

export function unavailableDescription(
  reason: string,
): TextGenerationDescription {
  return {
    available: false,
    reason,
    modelName: '',
    location: 'unknown',
    connectionFingerprint: '',
    capabilities: { jsonSchema: false },
  }
}

/** Synchronous snapshot used both for describe() and onWireMessages re-checks. */
export function resolveTextGenerationConnectionSync(
  settings: VerbexSettings,
): SyncConnectionSnapshot {
  const resolved = resolveChatModelId({ settings })
  const readiness = checkChatModelReadiness(settings, resolved.modelId)
  if (readiness.status !== 'ready') {
    return {
      available: false,
      reason: formatChatModelReadinessMessage(readiness),
    }
  }
  const { model, provider } = readiness
  const apiMode =
    provider.type === 'claude'
      ? 'anthropic-messages'
      : resolveOpenAIApiMode(model)
  const trimmedBaseUrl = provider.baseUrl?.trim()
  const rawAddress =
    provider.type === 'chatgpt'
      ? PROVIDER_DEFAULT_BASE_URLS.chatgpt
      : trimmedBaseUrl
        ? trimmedBaseUrl
        : PROVIDER_DEFAULT_BASE_URLS[provider.type]
  const address = normalizeAddress(rawAddress)
  const location = classifyAddressLocation(provider.type, rawAddress)
  const chatGptSessionId =
    provider.type === 'chatgpt'
      ? (chatGptPlanAccess()?.current()?.sessionId ?? '')
      : ''
  const material = JSON.stringify([
    provider.type,
    provider.id,
    model.id,
    model.model,
    apiMode,
    address,
    location,
    chatGptSessionId,
  ])
  const typeLabel = PROVIDER_TYPES_INFO[provider.type].label
  const providerLabel =
    provider.id && provider.id !== provider.type
      ? `${typeLabel} (${provider.id})`
      : typeLabel
  return {
    available: true,
    model,
    provider,
    modelName: model.id,
    providerLabel,
    location,
    jsonSchema: JSON_SCHEMA_PROVIDERS.has(provider.type),
    material,
  }
}

export async function resolveTextGenerationConnection(
  settings: VerbexSettings,
): Promise<ResolvedTextGenerationConnection> {
  const snapshot = resolveTextGenerationConnectionSync(settings)
  if (!snapshot.available) {
    return {
      available: false,
      description: unavailableDescription(snapshot.reason),
    }
  }
  const connectionFingerprint = await sha256Hex(snapshot.material)
  return {
    ...snapshot,
    description: {
      available: true,
      modelName: snapshot.modelName,
      location: snapshot.location,
      connectionFingerprint,
      capabilities: { jsonSchema: snapshot.jsonSchema },
    },
  }
}
