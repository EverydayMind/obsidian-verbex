import { LOCAL_E5_FP16_MODEL_ID } from '../../constants'
import { isLocalE5Warm, warmLocalE5 } from '../../core/rag/localE5'
import type { VectorNoteSearchResult } from '../../core/rag/ragEngine'
import { runtimeTimers } from '../../platform/runtime'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import type { RankedCandidateInput } from './linkSuggestionRanking'

export const MEANING_CANDIDATE_LIMIT = 60
export const DEFAULT_AUTO_DEADLINE_MS = 300
export const DEFAULT_AUTO_SLOW_THRESHOLD_MS = 50
export const DEFAULT_AUTO_BACKOFF_MS = 60_000
export const COMMAND_SEMANTIC_DEADLINE_MS = 2_000

export type LinkSuggestRagEngine = {
  getEmbeddingModelId: () => string | null
  isSemanticSearchReady: () => boolean
  findVectorNotesForText: (input: {
    text: string
    limit: number
    signal?: AbortSignal
    mode: 'auto' | 'command'
  }) => Promise<VectorNoteSearchResult>
}

export type LinkSuggestFooterNotice =
  | { kind: 'semantic_preparing' }
  | { kind: 'remote_sent'; provider: string }
  | { kind: 'remote_blocked_private'; provider: string }

export type LinkSuggestionSemanticPorts = {
  getRAGEngineIfReady: () => LinkSuggestRagEngine | null
  getRAGEngineIfCreated: () => LinkSuggestRagEngine | null
  openRAGEngine: (reason: string) => Promise<LinkSuggestRagEngine>
  isAiPrivatePath?: (path: string) => boolean
  isLocalE5Warm?: (device: 'cpu' | 'webgpu') => boolean
  warmLocalE5?: (device: 'cpu' | 'webgpu') => Promise<void>
  now?: () => number
  autoDeadlineMs?: number
  autoSlowThresholdMs?: number
  autoBackoffMs?: number
  commandDeadlineMs?: number
}

function resolveActiveEmbeddingInfo(
  settings: VerbexSettings,
  engine: LinkSuggestRagEngine,
): {
  modelId: string | null
  isLocalE5: boolean
  isRemote: boolean
  providerLabel: string
} {
  const modelId = engine.getEmbeddingModelId()
  if (!modelId) {
    return {
      modelId: null,
      isLocalE5: false,
      isRemote: false,
      providerLabel: '',
    }
  }
  const model = settings.embeddingModels.find((m) => m.id === modelId)
  if (!model) {
    // Fail closed: an unrecognized active model is never treated as local E5.
    const prefix = modelId.includes('/') ? modelId.split('/')[0] : modelId
    return {
      modelId,
      isLocalE5: false,
      isRemote: true,
      providerLabel: prefix,
    }
  }
  const isLocalE5 =
    model.id === LOCAL_E5_FP16_MODEL_ID && model.providerType === 'local'
  const provider = settings.providers.find((p) => p.id === model.providerId)
  const providerLabel = provider?.id ?? model.providerId ?? model.providerType
  return {
    modelId,
    isLocalE5,
    isRemote: !isLocalE5,
    providerLabel,
  }
}

export class LinkSuggestionSemanticRunner {
  private vectorInFlight = false
  private autoSemanticBackoffUntil = 0
  private autoSemanticDisabledForSession = false
  private consecutiveSlowAutoCount = 0
  private warmupStarted = false

  constructor(private readonly ports: LinkSuggestionSemanticPorts) {}

  isAutoSemanticDisabledForSession(): boolean {
    return this.autoSemanticDisabledForSession
  }

  async queryAuto(
    queryText: string,
    settings: VerbexSettings,
    outerSignal: AbortSignal,
  ): Promise<RankedCandidateInput[]> {
    const now = this.ports.now ?? Date.now
    if (this.autoSemanticDisabledForSession) return []
    if (now() < this.autoSemanticBackoffUntil) return []
    if (this.vectorInFlight) return []

    const engine = this.ports.getRAGEngineIfReady()
    if (!engine || !engine.isSemanticSearchReady()) return []

    const activeModel = resolveActiveEmbeddingInfo(settings, engine)
    if (!activeModel.isLocalE5) return []

    const checkWarm = this.ports.isLocalE5Warm ?? isLocalE5Warm
    const doWarm = this.ports.warmLocalE5 ?? warmLocalE5
    if (!checkWarm(settings.localEmbeddingDevice)) {
      if (!this.warmupStarted) {
        this.warmupStarted = true
        const backoffMs = this.ports.autoBackoffMs ?? DEFAULT_AUTO_BACKOFF_MS
        void doWarm(settings.localEmbeddingDevice).catch(() => {
          this.autoSemanticBackoffUntil = now() + backoffMs
        })
      }
      return []
    }

    const deadlineMs = this.ports.autoDeadlineMs ?? DEFAULT_AUTO_DEADLINE_MS
    const slowThresholdMs =
      this.ports.autoSlowThresholdMs ?? DEFAULT_AUTO_SLOW_THRESHOLD_MS
    const backoffMs = this.ports.autoBackoffMs ?? DEFAULT_AUTO_BACKOFF_MS

    const subController = new AbortController()
    let deadlineReached = false
    const forwardAbort = () => subController.abort()
    outerSignal.addEventListener('abort', forwardAbort, { once: true })
    if (outerSignal.aborted) subController.abort()

    let timer: ReturnType<typeof runtimeTimers.setTimeout> | null = null
    const deadlinePromise = new Promise<'deadline'>((resolve) => {
      timer = runtimeTimers.setTimeout(() => {
        deadlineReached = true
        subController.abort()
        resolve('deadline')
      }, deadlineMs)
    })

    this.vectorInFlight = true
    const vectorPromise = engine.findVectorNotesForText({
      text: queryText,
      limit: MEANING_CANDIDATE_LIMIT,
      signal: subController.signal,
      mode: 'auto',
    })
    void vectorPromise.then(
      (settled) => {
        this.vectorInFlight = false
        if (
          settled.vectorSource === 'cache_loading' ||
          settled.vectorSource === 'cache_retry_wait' ||
          settled.vectorSource === 'cache_unavailable'
        )
          return
        if (Math.max(settled.sqlMs, settled.maxStepMs) > slowThresholdMs) {
          this.consecutiveSlowAutoCount += 1
          if (this.consecutiveSlowAutoCount >= 2)
            this.autoSemanticDisabledForSession = true
        } else this.consecutiveSlowAutoCount = 0
        if (settled.failed && !settled.aborted) {
          this.autoSemanticBackoffUntil = now() + backoffMs
        }
      },
      () => {
        this.vectorInFlight = false
        if (!deadlineReached && !outerSignal.aborted) {
          this.autoSemanticBackoffUntil = now() + backoffMs
        }
      },
    )

    try {
      const raced = await Promise.race([vectorPromise, deadlinePromise])
      if (
        raced === 'deadline' ||
        deadlineReached ||
        outerSignal.aborted ||
        raced.aborted ||
        raced.failed ||
        (raced.vectorSource !== 'cache' && raced.vectorSource !== 'sql')
      ) {
        return []
      }
      return raced.notes.map((n) => ({ path: n.path, score: n.similarity }))
    } catch {
      return []
    } finally {
      if (timer) runtimeTimers.clearTimeout(timer)
      outerSignal.removeEventListener('abort', forwardAbort)
    }
  }

  async queryCommand(
    queryText: string,
    sourcePath: string,
    settings: VerbexSettings,
    outerSignal: AbortSignal,
  ): Promise<{
    candidates: RankedCandidateInput[]
    footerNotice: LinkSuggestFooterNotice | null
  }> {
    const engine = this.ports.getRAGEngineIfCreated()
    if (!engine) {
      // Start opening the engine in the background without blocking the command popup.
      try {
        void Promise.resolve(
          this.ports.openRAGEngine('link-suggest-command'),
        ).catch(() => undefined)
      } catch {
        // Ignore synchronous failure when triggering background engine open.
      }
      return {
        candidates: [],
        footerNotice: { kind: 'semantic_preparing' },
      }
    }

    if (!engine.isSemanticSearchReady()) {
      return { candidates: [], footerNotice: null }
    }

    const activeModel = resolveActiveEmbeddingInfo(settings, engine)
    const isPrivate = (this.ports.isAiPrivatePath ?? isAiPrivatePath)(
      sourcePath,
    )

    if (activeModel.isRemote && isPrivate) {
      return {
        candidates: [],
        footerNotice: {
          kind: 'remote_blocked_private',
          provider: activeModel.providerLabel,
        },
      }
    }

    if (this.vectorInFlight) {
      return { candidates: [], footerNotice: null }
    }

    const footerNotice: LinkSuggestFooterNotice | null = activeModel.isRemote
      ? { kind: 'remote_sent', provider: activeModel.providerLabel }
      : null

    const deadlineMs =
      this.ports.commandDeadlineMs ?? COMMAND_SEMANTIC_DEADLINE_MS
    const subController = new AbortController()
    let deadlineReached = false
    const forwardAbort = () => subController.abort()
    outerSignal.addEventListener('abort', forwardAbort, { once: true })
    if (outerSignal.aborted) subController.abort()

    let timer: ReturnType<typeof runtimeTimers.setTimeout> | null = null
    const deadlinePromise = new Promise<'deadline'>((resolve) => {
      timer = runtimeTimers.setTimeout(() => {
        deadlineReached = true
        subController.abort()
        resolve('deadline')
      }, deadlineMs)
    })

    this.vectorInFlight = true
    const vectorPromise = engine.findVectorNotesForText({
      text: queryText,
      limit: MEANING_CANDIDATE_LIMIT,
      signal: subController.signal,
      mode: 'command',
    })
    void vectorPromise.then(
      () => {
        this.vectorInFlight = false
      },
      () => {
        this.vectorInFlight = false
      },
    )

    try {
      const raced = await Promise.race([vectorPromise, deadlinePromise])
      if (
        raced === 'deadline' ||
        deadlineReached ||
        outerSignal.aborted ||
        raced.aborted ||
        raced.failed
      ) {
        return { candidates: [], footerNotice }
      }
      return {
        candidates: raced.notes.map((n) => ({
          path: n.path,
          score: n.similarity,
        })),
        footerNotice,
      }
    } catch {
      return { candidates: [], footerNotice }
    } finally {
      if (timer) runtimeTimers.clearTimeout(timer)
      outerSignal.removeEventListener('abort', forwardAbort)
    }
  }
}
