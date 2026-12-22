import { PROVIDER_DEFAULT_BASE_URLS } from '../../../constants'
import type { ChatModel } from '../../../types/chat-model.types'
import type {
  LLMOptions,
  LLMRequestBase,
  LLMRequestNonStreaming,
  LLMRequestStreaming,
} from '../../../types/llm/request'
import type {
  LLMResponseNonStreaming,
  LLMResponseStreaming,
  ToolCall,
} from '../../../types/llm/response'
import type { LLMProvider } from '../../../types/provider.types'
import { getJson, postStream } from '../../../utils/llm/httpTransport'
import { BaseLLMProvider } from '../base'
import type { ProviderModelListResult } from '../modelDiscovery.types'
import {
  resolveOpenAICompatibility,
  resolveOpenAIRequest,
} from '../openAIRequestPolicy'
import { responsesScope } from '../responsesReplay'
import { buildResponsesRequest } from '../responsesRequest'
import { decodeResponsesStream } from '../responsesStream'

import { type ChatGptPlanToken, chatGptPlanAccess } from './chatGptAccess'
import { mapChatGptError, mapChatGptFailure } from './chatGptErrorMapping'
import { ChatGptPlanError } from './chatGptErrors'
import { toChatGptPlanBody } from './chatGptPlanRequest'

type PlanProvider = Extract<LLMProvider, { type: 'chatgpt' }>
const BASE_URL = PROVIDER_DEFAULT_BASE_URLS.chatgpt

async function acquire(signal?: AbortSignal) {
  const access = chatGptPlanAccess()
  if (!access) throw new ChatGptPlanError('not_connected')
  signal?.throwIfAborted()
  const token = await access.acquire(signal)
  signal?.throwIfAborted()
  return { access, token }
}

export class ChatGptPlanProvider extends BaseLLMProvider<PlanProvider> {
  constructor({ id, type, tlsCaCertPath, supportsTools }: PlanProvider) {
    super({ id, type, tlsCaCertPath, supportsTools })
  }

  private transportOptions(
    token: ChatGptPlanToken,
    tls: ReturnType<BaseLLMProvider<PlanProvider>['getTlsOptions']>,
    options?: LLMOptions,
  ) {
    return {
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
      headers: { Authorization: `Bearer ${token.accessToken}` },
      tls,
    }
  }

  private async open(
    model: ChatModel,
    request: LLMRequestBase,
    options?: LLMOptions,
  ): Promise<AsyncIterable<LLMResponseStreaming>> {
    // Read first: its error names the user's certificate file and must be seen.
    const tls = this.getTlsOptions()
    try {
      const credential = await acquire(options?.signal)
      const { token } = credential
      const resolvedRequest = resolveOpenAIRequest(
        model,
        request.reasoning_effort === 'none' &&
          resolveOpenAICompatibility(model)?.supportsNone !== true
          ? { ...request, reasoning_effort: undefined }
          : request,
      )
      const provider = { ...this.provider, sessionId: token.sessionId }
      const scope = await responsesScope(model, provider, request.messages)
      const body = toChatGptPlanBody(
        await buildResponsesRequest(resolvedRequest, true, scope),
      )
      options?.signal?.throwIfAborted()
      const transport = this.transportOptions(token, tls, options)
      let source: Awaited<ReturnType<typeof postStream>>
      try {
        source = await postStream(`${BASE_URL}/responses`, body, transport)
      } catch (error) {
        throw mapChatGptError(error, credential, true)
      }
      return this.decode(source, scope, credential, options)
    } catch (error) {
      throw mapChatGptError(error)
    }
  }

  private async *decode(
    source: Awaited<ReturnType<typeof postStream>>,
    scope: Awaited<ReturnType<typeof responsesScope>>,
    credential: Awaited<ReturnType<typeof acquire>>,
    options?: LLMOptions,
  ): AsyncIterable<LLMResponseStreaming> {
    try {
      yield* decodeResponsesStream(source, scope, options, {
        fillTerminalOutputFromDoneItems: true,
        mapFailure: (code, param) =>
          mapChatGptFailure({ code, param }, credential),
      })
    } catch (error) {
      throw mapChatGptError(error, credential, true)
    }
  }

  async generateResponse(
    model: ChatModel,
    request: LLMRequestNonStreaming,
    options?: LLMOptions,
  ): Promise<LLMResponseNonStreaming> {
    const stream = await this.open(model, request, options)
    let content = ''
    for await (const chunk of stream) {
      const { delta, finish_reason } = chunk.choices[0]
      content += delta.content ?? ''
      if (finish_reason === null) continue
      const toolCalls = delta.tool_calls?.flatMap(
        ({ id, type, function: fn }): ToolCall[] =>
          type === 'function' && fn?.name
            ? [{ id, type, function: { ...fn, name: fn.name } }]
            : [],
      )
      return {
        id: chunk.id,
        model: chunk.model,
        object: 'chat.completion',
        usage: chunk.usage,
        choices: [
          {
            finish_reason,
            message: {
              role: 'assistant',
              content,
              ...(toolCalls?.length ? { tool_calls: toolCalls } : {}),
              ...(delta.responsesReplay
                ? { responsesReplay: delta.responsesReplay }
                : {}),
            },
          },
        ],
      }
    }
    throw new ChatGptPlanError('request_failed')
  }

  streamResponse(
    model: ChatModel,
    request: LLMRequestStreaming,
    options?: LLMOptions,
  ): Promise<AsyncIterable<LLMResponseStreaming>> {
    return this.open(model, request, options)
  }

  async listModels(options?: LLMOptions): Promise<ProviderModelListResult> {
    const tls = this.getTlsOptions()
    try {
      const credential = await acquire(options?.signal)
      const transport = this.transportOptions(credential.token, tls, options)
      let response: { models?: unknown } | null
      try {
        response = await getJson<typeof response>(
          `${BASE_URL}/models`,
          transport,
        )
      } catch (error) {
        throw mapChatGptError(
          error,
          credential,
          !(error instanceof SyntaxError),
        )
      }
      options?.signal?.throwIfAborted()
      if (!Array.isArray(response?.models))
        throw new ChatGptPlanError('request_failed')
      const models = response.models.flatMap((entry: unknown) => {
        if (!entry || typeof entry !== 'object') return []
        const {
          slug,
          display_name: displayName,
          visibility,
          context_window: contextWindow,
        } = entry as Record<string, unknown>
        if (visibility !== 'list' || typeof slug !== 'string' || !slug.trim())
          return []
        return [
          {
            id: slug,
            model: slug,
            ...(typeof displayName === 'string' && displayName.trim()
              ? { displayName }
              : {}),
            ...(typeof contextWindow === 'number' &&
            Number.isInteger(contextWindow) &&
            contextWindow > 0
              ? { context_window: contextWindow }
              : {}),
          },
        ]
      })
      return { source: 'remote', models }
    } catch (error) {
      throw mapChatGptError(error)
    }
  }

  async getEmbedding(): Promise<number[]> {
    throw new ChatGptPlanError('unsupported')
  }
}
