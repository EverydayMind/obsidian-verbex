// text-generation-v1: one plugin asks another for one piece of generated text.
// The rules that types cannot express are in README.md next to this file.

/** The own data property of a plugin instance that holds its provider. */
export const TEXT_GENERATION_V1 = Symbol.for('obsidian-text-generation.v1')

export const TEXT_GENERATION_LIMITS = {
  /** systemPrompt and userPrompt together, in UTF-16 code units. */
  promptChars: 200_000,
  /** JSON.stringify(schema), in UTF-16 code units. */
  schemaChars: 50_000,
  sourcePaths: 50,
  requestIdChars: 100,
} as const

export type TextGenerationProviderV1 = {
  readonly protocol: 'obsidian-text-generation'
  readonly protocolVersion: 1
  /** Never sends anything, never starts a login and never rejects. */
  readonly describe: () => Promise<TextGenerationDescription>
  /** Never rejects: every outcome is a result. */
  readonly generateText: (
    request: TextGenerationRequest,
    signal?: AbortSignal,
  ) => Promise<TextGenerationResult>
}

export type TextGenerationDescription = {
  available: boolean
  /** One sentence for the person, when it is not available. */
  reason?: string
  /** The model that would answer now, as the person knows it. Empty if none. */
  modelName: string
  /** Where the text goes: this computer, a service outside it, or not known. */
  location: 'local' | 'external' | 'unknown'
  /**
   * Changes whenever the model, the service, the address or the account
   * changes. Opaque, without keys or addresses in it. Empty if not available.
   */
  connectionFingerprint: string
  capabilities: {
    /** A json_schema response format is enforced, not only described. */
    jsonSchema: boolean
  }
}

export type TextGenerationRequest = {
  /** Unique for every call of the caller. */
  requestId: string
  /** manifest.id of the calling plugin. It names the caller, it proves nothing. */
  callerPluginId: string
  /** From the description that the person saw before asking. */
  connectionFingerprint: string
  /** Instructions of the calling plugin. Never text from a note. */
  systemPrompt?: string
  /** What the person typed or chose. */
  userPrompt: string
  /**
   * Vault paths of every note that any part of the prompts came from, and an
   * empty list if the person typed all of it. For the privacy rules of the
   * provider only: it must not send them.
   */
  sourcePaths: readonly string[]
  /** Left out or "text": plain text. */
  responseFormat?: TextGenerationFormat
  /** A wish: the provider lowers it to what the model allows. */
  maxOutputTokens?: number
}

export type TextGenerationFormat =
  | { type: 'text' }
  | {
      type: 'json_schema'
      /** Letters, digits, "_" and "-", at most 64. */
      name: string
      schema: Readonly<Record<string, unknown>>
    }

export type TextGenerationResult =
  | {
      ok: true
      requestId: string
      /** Exactly what the model wrote: not trimmed, corrected or completed. */
      text: string
      /** "length": cut at the output limit. "other": any other early end. */
      finishReason: 'stop' | 'length' | 'other'
      modelName?: string
      usage?: {
        inputTokens: number
        outputTokens: number
        estimated: boolean
      }
    }
  | {
      ok: false
      requestId: string
      code: TextGenerationErrorCode
      /** One sentence for the person, without keys, headers or prompts. */
      message?: string
    }

export type TextGenerationErrorCode =
  /** No usable model or login. */
  | 'NOT_CONNECTED'
  /** The person said no in the provider. */
  | 'DECLINED'
  /** Another request of this provider is still running. */
  | 'BUSY'
  /** The connection is no longer the one in connectionFingerprint. */
  | 'CONNECTION_CHANGED'
  /** A source note may not be sent to an AI service. */
  | 'PRIVACY_BLOCKED'
  /** The request breaks this contract. */
  | 'INVALID_REQUEST'
  /** The prompts do not fit the model. */
  | 'INPUT_TOO_LONG'
  /** A rate, usage or credit limit of the service. */
  | 'LIMIT_REACHED'
  | 'TIMEOUT'
  /** signal was aborted, or the provider was turned off. */
  | 'CANCELLED'
  /** Anything else. It may have been sent and charged. */
  | 'FAILED'
