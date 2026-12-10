import type { IndexMutationEvent } from '../../database/modules/vector/VectorManager'
import type {
  EmbeddingRowMeta,
  EmbeddingTextRow,
} from '../../database/modules/vector/VectorRepository'
import { runtimeTimers } from '../../platform/runtime'
import { INPUT_IDLE_GATES } from '../background/inputActivity'

import {
  type CachedNoteVectors,
  type ScoredCandidate,
  compareCandidates,
  normalizeQueryVector,
  parseAndQuantizeInto,
  partialSelectTopK,
} from './noteVectorMath'

export const NOTE_VECTOR_CACHE_MAX_ROWS = 100_000
export const NOTE_VECTOR_CACHE_INITIAL_PATH_BATCH = 8
export const NOTE_VECTOR_CACHE_MIN_PATH_BATCH = 1
export const NOTE_VECTOR_CACHE_MAX_PATH_BATCH = 8
export const NOTE_VECTOR_CACHE_META_SLOW_MS = 12
export const NOTE_VECTOR_CACHE_META_FAST_MS = 4
export const NOTE_VECTOR_CACHE_ID_BATCH = 128
export const NOTE_VECTOR_CACHE_LONG_STEP_MS = 50
export const NOTE_VECTOR_CACHE_MAX_LONG_STEPS = 10
export const NOTE_VECTOR_CACHE_MAX_LONG_STREAK = 3
export const NOTE_VECTOR_CACHE_LONG_STEP_COOLDOWN_MS = 2_000
export const NOTE_VECTOR_CACHE_QUERY_STEP_MS = 8
export const NOTE_VECTOR_CACHE_QUERY_CHECK_EVERY_ROWS = 256
export const NOTE_VECTOR_CACHE_FILTER_CHECK_EVERY = 16
export const NOTE_VECTOR_CACHE_DEQUEUE_MAX_INSPECT = 64
export const NOTE_VECTOR_CACHE_DEQUEUE_MAX_MS = 4
export const NOTE_VECTOR_CACHE_SELECT_K_MULTIPLIER = 4
export const NOTE_VECTOR_CACHE_RETRY_WAIT_MS = 60_000
export const NOTE_VECTOR_CACHE_MAX_ATTEMPTS = 3
export const NOTE_VECTOR_CACHE_INPUT_QUIET_MS =
  INPUT_IDLE_GATES.vectorCache.quietMs
export const NOTE_VECTOR_CACHE_INPUT_MAX_DEFER_MS =
  INPUT_IDLE_GATES.vectorCache.maxDeferMs
export const NOTE_VECTOR_CACHE_INPUT_POLL_MS = 250

export type NoteVectorCacheState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'failed'
  | 'unavailable'

export type NoteVectorCacheSource =
  | 'cache'
  | 'cache_loading'
  | 'cache_retry_wait'
  | 'cache_unavailable'

export type NoteVectorCacheFileInfo = {
  extension: string
  mtime: number
}

export type NoteVectorCachePorts = {
  getEmbeddingRowMetaByPaths: (
    paths: readonly string[],
  ) => Promise<EmbeddingRowMeta[]>
  getEmbeddingTextsByIds: (
    ids: readonly number[],
  ) => Promise<EmbeddingTextRow[]>
  getMarkdownFilePaths: () => string[]
  getFileInfo: (path: string) => NoteVectorCacheFileInfo | null
  isEligible: (path: string) => boolean
  getActiveModel: () => { id: string; dimension: number } | null
  getQueryEmbedding: (text: string, signal?: AbortSignal) => Promise<number[]>
  lastInputAt?: () => number | null
  now?: () => number
  monotonicNow?: () => number
  yieldToEventLoop?: () => Promise<void>
  sleep?: (ms: number) => Promise<void>
  maxRows?: number
}

export type NoteVectorCacheStats = {
  state: NoteVectorCacheState
  rows: number
  paths: number
  bytes: number
  initialLoadMs: number | null
  maxLoadStepMs: number
  longLoadSteps: number
  /** Retry budget: consecutive failed initial-load attempts. */
  attempts: number
  /** Diagnostic: total initial loads started. */
  loads: number
  generation: number
  loopActive: boolean
}

export type NoteVectorCacheQueryInput = {
  text: string
  limit: number
  minSimilarity: number
  signal?: AbortSignal
}

export type NoteVectorCacheQueryResult = {
  notes: { path: string; similarity: number }[]
  elapsedMs: number
  sqlMs: number
  maxStepMs: number
  failed: boolean
  aborted: boolean
  vectorSource: NoteVectorCacheSource
}

function defaultYieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => {
    runtimeTimers.setTimeout(resolve, 0)
  })
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    runtimeTimers.setTimeout(resolve, ms)
  })
}

function defaultMonotonicNow(): number {
  return typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function isMarkdownPath(path: string): boolean {
  return path.toLowerCase().endsWith('.md')
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  return error instanceof Error && error.name === 'AbortError'
}

type PathBucket = {
  path: string
  mtime: number
  version: number
  ids: number[]
  q: Int8Array
  scale: Float32Array
  cursor: number
  returned: number
  dropped: boolean
}

type AdoptedCandidate = {
  path: string
  similarity: number
  entry: CachedNoteVectors
}

export class NoteVectorCache {
  private state: NoteVectorCacheState = 'idle'
  private generation = 0
  private activeLoopToken: number | null = null
  private boundModel: { id: string; dimension: number } | null = null
  private entries = new Map<string, CachedNoteVectors>()
  private pendingQueue = new Set<string>()
  private awaitingInsert = new Set<string>()
  private pathVersions = new Map<string, number>()
  private totalRows = 0
  private totalBytes = 0
  private attempts = 0
  private loads = 0
  private failedAt: number | null = null
  private initialLoadStartedAt: number | null = null
  private initialLoadMs: number | null = null
  private maxLoadStepMs = 0
  private longLoadSteps = 0
  private longLoadStreak = 0

  private readonly now: () => number
  private readonly monotonicNow: () => number
  private readonly yieldToEventLoop: () => Promise<void>
  private readonly sleep: (ms: number) => Promise<void>
  private readonly maxRows: number

  constructor(private readonly ports: NoteVectorCachePorts) {
    this.now = ports.now ?? Date.now
    this.monotonicNow = ports.monotonicNow ?? defaultMonotonicNow
    this.yieldToEventLoop = ports.yieldToEventLoop ?? defaultYieldToEventLoop
    this.sleep = ports.sleep ?? defaultSleep
    this.maxRows = ports.maxRows ?? NOTE_VECTOR_CACHE_MAX_ROWS
  }

  getStats(): NoteVectorCacheStats {
    return {
      state: this.state,
      rows: this.totalRows,
      paths: this.entries.size,
      bytes: this.totalBytes,
      initialLoadMs: this.initialLoadMs,
      maxLoadStepMs: this.maxLoadStepMs,
      longLoadSteps: this.longLoadSteps,
      attempts: this.attempts,
      loads: this.loads,
      generation: this.generation,
      loopActive: this.activeLoopToken !== null,
    }
  }

  currentVectorSource(): NoteVectorCacheSource {
    if (this.state === 'ready') return 'cache'
    if (this.state === 'failed') return 'cache_retry_wait'
    if (this.state === 'unavailable') return 'cache_unavailable'
    return 'cache_loading'
  }

  invalidate(): void {
    this.generation += 1
    this.clearMemory()
    this.state = 'idle'
    this.attempts = 0
    this.failedAt = null
    this.boundModel = null
    this.initialLoadStartedAt = null
    this.initialLoadMs = null
    this.maxLoadStepMs = 0
    this.longLoadSteps = 0
    this.longLoadStreak = 0
  }

  onIndexMutation(event: IndexMutationEvent): void {
    if (!this.boundModel || event.modelId !== this.boundModel.id) {
      return
    }
    if (event.kind === 'all') {
      this.invalidate()
      return
    }
    if (this.state !== 'loading' && this.state !== 'ready') return
    let queuedAny = false
    for (const path of event.paths) {
      if (!isMarkdownPath(path)) continue
      this.removeEntry(path)
      this.pathVersions.set(path, (this.pathVersions.get(path) ?? 0) + 1)
      this.pendingQueue.delete(path)
      if (event.phase === 'deleted') {
        // Hold the note out until the run's insert notification arrives so a
        // half-inserted note is never loaded.
        this.awaitingInsert.add(path)
      } else {
        this.awaitingInsert.delete(path)
        this.pendingQueue.add(path)
        queuedAny = true
      }
    }
    if (queuedAny && this.state === 'ready' && this.activeLoopToken === null) {
      this.startUpdateLoop()
    }
  }

  async query(
    input: NoteVectorCacheQueryInput,
  ): Promise<NoteVectorCacheQueryResult> {
    const wallStart = this.now()
    const text = input.text.trim()
    const limit = Math.max(0, Math.floor(input.limit))

    if (input.signal?.aborted) {
      return this.makeResult(wallStart, {
        aborted: true,
        vectorSource: this.currentVectorSource(),
      })
    }
    if (!text || limit === 0) {
      return this.makeResult(wallStart, {
        vectorSource: this.currentVectorSource(),
      })
    }

    if (this.state === 'idle') {
      return this.makeResult(wallStart, {
        vectorSource: this.startInitialLoad()
          ? 'cache_loading'
          : 'cache_unavailable',
      })
    }
    if (this.state === 'loading') {
      return this.makeResult(wallStart, { vectorSource: 'cache_loading' })
    }
    if (this.state === 'failed') {
      const failedAt = this.failedAt ?? 0
      if (this.now() - failedAt < NOTE_VECTOR_CACHE_RETRY_WAIT_MS) {
        return this.makeResult(wallStart, { vectorSource: 'cache_retry_wait' })
      }
      return this.makeResult(wallStart, {
        vectorSource: this.startInitialLoad()
          ? 'cache_loading'
          : 'cache_unavailable',
      })
    }
    if (this.state === 'unavailable') {
      return this.makeResult(wallStart, { vectorSource: 'cache_unavailable' })
    }

    // State is 'ready': fix generation, model, and dimension before embedding.
    const startGen = this.generation
    const boundModel = this.boundModel
    if (!boundModel || this.isQueryStale(startGen, boundModel)) {
      return this.makeResult(wallStart, { vectorSource: 'cache_loading' })
    }
    const dimension = boundModel.dimension

    let rawQueryVector: number[]
    try {
      rawQueryVector = await this.ports.getQueryEmbedding(
        text.slice(0, 12000),
        input.signal,
      )
    } catch (error) {
      if (isAbortError(error, input.signal)) {
        return this.makeResult(wallStart, {
          aborted: true,
          vectorSource: 'cache',
        })
      }
      // An invalidated generation is not a real embedding failure.
      if (this.isQueryStale(startGen, boundModel)) {
        return this.makeResult(wallStart, { vectorSource: 'cache_loading' })
      }
      return this.makeResult(wallStart, {
        failed: true,
        vectorSource: 'cache',
      })
    }

    if (input.signal?.aborted) {
      return this.makeResult(wallStart, {
        aborted: true,
        vectorSource: 'cache',
      })
    }
    if (this.isQueryStale(startGen, boundModel)) {
      return this.makeResult(wallStart, { vectorSource: 'cache_loading' })
    }

    let maxStepMs = 0
    let stepStart = this.monotonicNow()
    const recordStep = (): number => {
      const elapsed = Math.max(0, this.monotonicNow() - stepStart)
      if (elapsed > maxStepMs) maxStepMs = elapsed
      return elapsed
    }
    const checkAfterYield = (): NoteVectorCacheQueryResult | null => {
      if (input.signal?.aborted) {
        return this.makeResult(wallStart, {
          maxStepMs,
          aborted: true,
          vectorSource: 'cache',
        })
      }
      if (this.state !== 'ready' || this.generation !== startGen) {
        return this.makeResult(wallStart, {
          maxStepMs,
          vectorSource: 'cache_loading',
        })
      }
      return null
    }
    // Candidates adopted so far; `adoptedBeforeLastYield` of them predate the
    // last yield and must be re-validated before returning.
    const adopted: AdoptedCandidate[] = []
    let adoptedBeforeLastYield = 0
    // Yields when the current synchronous step exceeded its budget.
    const yieldIfOverBudget =
      async (): Promise<NoteVectorCacheQueryResult | null> => {
        const elapsed = this.monotonicNow() - stepStart
        if (elapsed <= NOTE_VECTOR_CACHE_QUERY_STEP_MS) return null
        if (elapsed > maxStepMs) maxStepMs = elapsed
        await this.yieldToEventLoop()
        const stopped = checkAfterYield()
        if (stopped) return stopped
        stepStart = this.monotonicNow()
        adoptedBeforeLastYield = adopted.length
        return null
      }

    const qv = normalizeQueryVector(rawQueryVector, dimension)
    if (!qv) {
      recordStep()
      return this.makeResult(wallStart, {
        maxStepMs,
        failed: true,
        vectorSource: 'cache',
      })
    }

    const snapshot = [...this.entries.entries()]
    const aboveMin: ScoredCandidate[] = []
    let rowsSinceClockCheck = 0

    for (const [path, entry] of snapshot) {
      let bestScore = -Infinity
      const { q, scale, rows } = entry

      for (let r = 0; r < rows; r += 1) {
        const base = r * dimension
        let dot = 0
        for (let j = 0; j < dimension; j += 1) {
          dot += q[base + j] * qv[j]
        }
        const score = scale[r] * dot
        if (score > bestScore) bestScore = score

        rowsSinceClockCheck += 1
        if (rowsSinceClockCheck >= NOTE_VECTOR_CACHE_QUERY_CHECK_EVERY_ROWS) {
          rowsSinceClockCheck = 0
          const stopped = await yieldIfOverBudget()
          if (stopped) return stopped
        }
      }

      if (bestScore > input.minSimilarity) {
        aboveMin.push({ path, score: bestScore, entry })
      }
    }

    const k = Math.max(1, limit * NOTE_VECTOR_CACHE_SELECT_K_MULTIPLIER)
    let inspectedSinceClockCheck = 0
    let remainingStart = 0

    while (adopted.length < limit && remainingStart < aboveMin.length) {
      const preSelectStop = await yieldIfOverBudget()
      if (preSelectStop) return preSelectStop

      const batchEnd = Math.min(aboveMin.length, remainingStart + k)
      partialSelectTopK(aboveMin, remainingStart, aboveMin.length, batchEnd)
      const batchSorted = aboveMin
        .slice(remainingStart, batchEnd)
        .sort(compareCandidates)

      for (
        let i = 0;
        i < batchSorted.length && adopted.length < limit;
        i += 1
      ) {
        const cand = batchSorted[i]
        if (this.isCandidateCurrent(cand.path, cand.entry)) {
          adopted.push({
            path: cand.path,
            similarity: cand.score,
            entry: cand.entry,
          })
        }

        // isEligible can be expensive, so count every inspected candidate.
        inspectedSinceClockCheck += 1
        if (inspectedSinceClockCheck >= NOTE_VECTOR_CACHE_FILTER_CHECK_EVERY) {
          inspectedSinceClockCheck = 0
          const stopped = await yieldIfOverBudget()
          if (stopped) return stopped
        }
      }

      remainingStart = batchEnd
    }

    // Re-validate candidates adopted before the last yield: a path
    // notification may have removed their entries meanwhile. Not refilled.
    const notes: { path: string; similarity: number }[] = []
    for (let i = 0; i < adopted.length; i += 1) {
      const cand = adopted[i]
      if (
        i < adoptedBeforeLastYield &&
        !this.isCandidateCurrent(cand.path, cand.entry)
      ) {
        continue
      }
      notes.push({ path: cand.path, similarity: cand.similarity })
    }

    recordStep()
    const finalStop = checkAfterYield()
    if (finalStop) return finalStop

    return this.makeResult(wallStart, {
      notes,
      maxStepMs,
      vectorSource: 'cache',
    })
  }

  private isQueryStale(
    startGen: number,
    boundModel: { id: string; dimension: number },
  ): boolean {
    if (this.state !== 'ready' || this.generation !== startGen) return true
    const active = this.ports.getActiveModel()
    return (
      !active ||
      active.id !== boundModel.id ||
      active.dimension !== boundModel.dimension
    )
  }

  /** Same entry object, markdown file present, mtime matches, eligible. */
  private isCandidateCurrent(path: string, entry: CachedNoteVectors): boolean {
    if (this.entries.get(path) !== entry) return false
    const info = this.ports.getFileInfo(path)
    return (
      info !== null &&
      info.extension.toLowerCase() === 'md' &&
      info.mtime === entry.mtime &&
      this.ports.isEligible(path)
    )
  }

  private makeResult(
    wallStart: number,
    fields: {
      notes?: { path: string; similarity: number }[]
      maxStepMs?: number
      failed?: boolean
      aborted?: boolean
      vectorSource: NoteVectorCacheSource
    },
  ): NoteVectorCacheQueryResult {
    return {
      notes: fields.notes ?? [],
      elapsedMs: Math.max(0, this.now() - wallStart),
      sqlMs: 0,
      maxStepMs: fields.maxStepMs ?? 0,
      failed: fields.failed ?? false,
      aborted: fields.aborted ?? false,
      vectorSource: fields.vectorSource,
    }
  }

  private clearMemory(): void {
    this.entries.clear()
    this.pendingQueue.clear()
    this.awaitingInsert.clear()
    this.pathVersions.clear()
    this.totalRows = 0
    this.totalBytes = 0
  }

  private removeEntry(path: string): void {
    const existing = this.entries.get(path)
    if (!existing) return
    this.totalRows -= existing.rows
    this.totalBytes -= existing.q.byteLength + existing.scale.byteLength
    this.entries.delete(path)
  }

  private replaceEntry(path: string, next: CachedNoteVectors | null): boolean {
    const existing = this.entries.get(path)
    const oldRows = existing?.rows ?? 0
    const oldBytes = existing
      ? existing.q.byteLength + existing.scale.byteLength
      : 0
    if (next === null || next.rows === 0) {
      if (existing) {
        this.totalRows -= oldRows
        this.totalBytes -= oldBytes
        this.entries.delete(path)
      }
      return true
    }
    const nextTotalRows = this.totalRows - oldRows + next.rows
    if (nextTotalRows > this.maxRows) {
      return false
    }
    const nextBytes = next.q.byteLength + next.scale.byteLength
    this.totalRows = nextTotalRows
    this.totalBytes = this.totalBytes - oldBytes + nextBytes
    this.entries.set(path, next)
    return true
  }

  private isTokenCurrent(token: number): boolean {
    return this.generation === token
  }

  private startInitialLoad(): boolean {
    const model = this.ports.getActiveModel()
    if (!model || model.dimension <= 0) {
      return false
    }
    this.generation += 1
    const token = this.generation
    this.clearMemory()
    this.boundModel = { id: model.id, dimension: model.dimension }
    this.state = 'loading'
    this.attempts += 1
    this.loads += 1
    this.failedAt = null
    this.longLoadSteps = 0
    this.longLoadStreak = 0
    this.initialLoadStartedAt = this.monotonicNow()
    this.initialLoadMs = null

    this.activeLoopToken = token
    void this.runLoop(token, true)
    return true
  }

  private startUpdateLoop(): void {
    if (this.state !== 'ready' || !this.boundModel) return
    const token = this.generation
    this.longLoadSteps = 0
    this.longLoadStreak = 0
    this.activeLoopToken = token
    void this.runLoop(token, false)
  }

  /**
   * Takes up to `limit` loadable paths off the queue. Stops after 64 inspected
   * paths or 4ms. Missing, non-markdown, ineligible, and awaiting-insert paths
   * are dropped.
   */
  private takeBatch(limit: number): string[] {
    const batch: string[] = []
    const startedAt = this.monotonicNow()
    let inspected = 0
    for (const path of this.pendingQueue) {
      this.pendingQueue.delete(path)
      inspected += 1
      if (!this.awaitingInsert.has(path)) {
        const info = this.ports.getFileInfo(path)
        if (
          info !== null &&
          info.extension.toLowerCase() === 'md' &&
          this.ports.isEligible(path)
        ) {
          batch.push(path)
        }
      }
      if (
        batch.length >= limit ||
        inspected >= NOTE_VECTOR_CACHE_DEQUEUE_MAX_INSPECT ||
        this.monotonicNow() - startedAt >= NOTE_VECTOR_CACHE_DEQUEUE_MAX_MS
      ) {
        break
      }
    }
    return batch
  }

  private async waitForInputIdle(token: number): Promise<boolean> {
    const lastInputAtFn = this.ports.lastInputAt
    if (!lastInputAtFn) return this.isTokenCurrent(token)

    const waitStartedAt = this.now()
    while (this.isTokenCurrent(token)) {
      const lastInput = lastInputAtFn()
      const currentNow = this.now()
      if (
        lastInput === null ||
        currentNow - lastInput >= NOTE_VECTOR_CACHE_INPUT_QUIET_MS
      ) {
        return true
      }
      if (currentNow - waitStartedAt >= NOTE_VECTOR_CACHE_INPUT_MAX_DEFER_MS) {
        return true
      }
      await this.sleep(NOTE_VECTOR_CACHE_INPUT_POLL_MS)
    }
    return false
  }

  private transitionToUnavailable(token: number): void {
    if (!this.isTokenCurrent(token)) return
    this.generation += 1
    this.clearMemory()
    this.state = 'unavailable'
    this.failedAt = null
  }

  private recordLoadStep(
    token: number,
    elapsedMs: number,
  ): 'next' | 'cool' | 'stop' {
    const clamped = Math.max(0, elapsedMs)
    if (clamped > this.maxLoadStepMs) {
      this.maxLoadStepMs = clamped
    }
    if (clamped <= NOTE_VECTOR_CACHE_LONG_STEP_MS) {
      this.longLoadStreak = 0
      return 'next'
    }
    this.longLoadSteps += 1
    this.longLoadStreak += 1
    if (
      this.longLoadStreak >= NOTE_VECTOR_CACHE_MAX_LONG_STREAK ||
      this.longLoadSteps >= NOTE_VECTOR_CACHE_MAX_LONG_STEPS
    ) {
      this.transitionToUnavailable(token)
      return 'stop'
    }
    return 'cool'
  }

  /**
   * Records a load step and paces the next one: a yield after a short step
   * (skipped when yieldAfterShortStep is false, as after a commit, since the
   * next step waits for input idle anyway); after a long one, a cool-down and
   * a fresh input-idle wait. Returns false when the cache gave up. Callers
   * re-check the token after awaiting.
   */
  private async afterLoadStep(
    token: number,
    elapsedMs: number,
    yieldAfterShortStep = true,
  ): Promise<boolean> {
    const verdict = this.recordLoadStep(token, elapsedMs)
    if (verdict === 'stop') return false
    if (verdict === 'cool') {
      await this.sleep(NOTE_VECTOR_CACHE_LONG_STEP_COOLDOWN_MS)
      await this.waitForInputIdle(token)
      return true
    }
    if (!yieldAfterShortStep) return true
    await this.yieldToEventLoop()
    return true
  }

  /** Marks buckets whose path changed, vanished, or became ineligible. */
  private dropStaleBuckets(buckets: Iterable<PathBucket>): void {
    for (const bucket of buckets) {
      if (bucket.dropped) continue
      if (!this.isBucketCurrent(bucket)) bucket.dropped = true
    }
  }

  private isBucketCurrent(bucket: PathBucket): boolean {
    if ((this.pathVersions.get(bucket.path) ?? 0) !== bucket.version) {
      return false
    }
    const info = this.ports.getFileInfo(bucket.path)
    return (
      info !== null &&
      info.extension.toLowerCase() === 'md' &&
      info.mtime === bucket.mtime &&
      this.ports.isEligible(bucket.path)
    )
  }

  private async runLoop(token: number, isInitialLoad: boolean): Promise<void> {
    let pathBatchSize = NOTE_VECTOR_CACHE_INITIAL_PATH_BATCH
    let needsFill = isInitialLoad
    let scratch: Float32Array | undefined

    try {
      while (
        this.isTokenCurrent(token) &&
        (needsFill || this.pendingQueue.size > 0)
      ) {
        const idleOk = await this.waitForInputIdle(token)
        if (!idleOk || !this.isTokenCurrent(token)) return

        if (needsFill) {
          needsFill = false
          const fillStart = this.monotonicNow()
          for (const path of this.ports.getMarkdownFilePaths()) {
            if (isMarkdownPath(path)) this.pendingQueue.add(path)
          }
          const fillMs = this.monotonicNow() - fillStart
          if (!(await this.afterLoadStep(token, fillMs))) return
          if (!this.isTokenCurrent(token)) return
        }
        if (this.pendingQueue.size === 0) break

        // Take the batch BEFORE awaiting any query so mutations arriving
        // in-flight re-queue cleanly. Eligibility is checked here.
        const metaStart = this.monotonicNow()
        const batchPaths = this.takeBatch(pathBatchSize)
        if (batchPaths.length === 0) {
          const emptyMs = this.monotonicNow() - metaStart
          if (!(await this.afterLoadStep(token, emptyMs))) return
          if (!this.isTokenCurrent(token)) return
          continue
        }

        const batchVersions = new Map<string, number>()
        for (const path of batchPaths) {
          batchVersions.set(path, this.pathVersions.get(path) ?? 0)
        }

        const metaRows = await this.ports.getEmbeddingRowMetaByPaths(batchPaths)
        if (!this.isTokenCurrent(token)) return
        const boundModel = this.boundModel
        if (!boundModel) return
        const dimension = boundModel.dimension

        const pathFileState = new Map<
          string,
          { mtime: number; eligible: boolean }
        >()
        for (const path of batchPaths) {
          if ((this.pathVersions.get(path) ?? 0) !== batchVersions.get(path)) {
            continue
          }
          const info = this.ports.getFileInfo(path)
          const eligible =
            info !== null &&
            info.extension.toLowerCase() === 'md' &&
            this.ports.isEligible(path)
          pathFileState.set(path, { mtime: info?.mtime ?? -1, eligible })
        }

        const idsByPath = new Map<string, { mtime: number; ids: number[] }>()
        for (const row of metaRows) {
          const fileState = pathFileState.get(row.path)
          if (!fileState || !fileState.eligible) continue
          if (
            row.model !== boundModel.id ||
            row.dimension !== boundModel.dimension
          ) {
            continue
          }
          const rowMtime =
            typeof row.mtime === 'number' ? row.mtime : Number(row.mtime)
          if (!Number.isFinite(rowMtime) || rowMtime !== fileState.mtime) {
            continue
          }
          let bucket = idsByPath.get(row.path)
          if (!bucket) {
            bucket = { mtime: fileState.mtime, ids: [] }
            idsByPath.set(row.path, bucket)
          }
          bucket.ids.push(row.id)
        }

        for (const path of batchPaths) {
          if (!pathFileState.has(path)) continue
          if (!idsByPath.has(path)) {
            this.replaceEntry(path, null)
          }
        }

        let projectedRows = this.totalRows
        for (const [path, bucket] of idsByPath) {
          const existing = this.entries.get(path)
          projectedRows =
            projectedRows - (existing?.rows ?? 0) + bucket.ids.length
          if (projectedRows > this.maxRows) {
            this.transitionToUnavailable(token)
            return
          }
        }

        // Destination buffers sized from the ids chosen in this step.
        const buckets = new Map<string, PathBucket>()
        const ownerById = new Map<number, PathBucket>()
        const workIds: number[] = []
        const workOwner: PathBucket[] = []
        for (const [path, picked] of idsByPath) {
          const bucket: PathBucket = {
            path,
            mtime: picked.mtime,
            version: batchVersions.get(path) ?? 0,
            ids: picked.ids,
            q: new Int8Array(picked.ids.length * dimension),
            scale: new Float32Array(picked.ids.length),
            cursor: 0,
            returned: 0,
            dropped: false,
          }
          buckets.set(path, bucket)
          for (const id of picked.ids) {
            ownerById.set(id, bucket)
            workIds.push(id)
            workOwner.push(bucket)
          }
        }

        const metaElapsed = this.monotonicNow() - metaStart
        if (metaElapsed > NOTE_VECTOR_CACHE_META_SLOW_MS) {
          pathBatchSize = Math.max(
            NOTE_VECTOR_CACHE_MIN_PATH_BATCH,
            Math.floor(pathBatchSize / 2),
          )
        } else if (metaElapsed < NOTE_VECTOR_CACHE_META_FAST_MS) {
          pathBatchSize = Math.min(
            NOTE_VECTOR_CACHE_MAX_PATH_BATCH,
            pathBatchSize * 2,
          )
        }

        if (!(await this.afterLoadStep(token, metaElapsed))) return
        if (!this.isTokenCurrent(token)) return

        if (!scratch || scratch.length !== dimension) {
          scratch = new Float32Array(dimension)
        }
        let offset = 0
        while (offset < workIds.length) {
          const vecIdleOk = await this.waitForInputIdle(token)
          if (!vecIdleOk || !this.isTokenCurrent(token)) return

          // Re-check every path of the batch right before reading its vectors.
          const vecStart = this.monotonicNow()
          this.dropStaleBuckets(buckets.values())
          const idSlice: number[] = []
          while (
            offset < workIds.length &&
            idSlice.length < NOTE_VECTOR_CACHE_ID_BATCH
          ) {
            if (!workOwner[offset].dropped) idSlice.push(workIds[offset])
            offset += 1
          }
          if (idSlice.length === 0) break

          const textRows = await this.ports.getEmbeddingTextsByIds(idSlice)
          if (!this.isTokenCurrent(token)) return

          for (const textRow of textRows) {
            const owner = ownerById.get(textRow.id)
            if (!owner) continue
            ownerById.delete(textRow.id)
            owner.returned += 1
            if (owner.dropped || owner.cursor >= owner.ids.length) continue
            const scale = parseAndQuantizeInto(
              textRow.text,
              dimension,
              owner.q,
              owner.cursor * dimension,
              scratch,
            )
            if (scale !== null) {
              owner.scale[owner.cursor] = scale
              owner.cursor += 1
            }
          }

          const vecMs = this.monotonicNow() - vecStart
          if (!(await this.afterLoadStep(token, vecMs))) return
          if (!this.isTokenCurrent(token)) return
        }

        // Commit: proportional to the number of paths, not rows.
        const commitStart = this.monotonicNow()
        for (const bucket of buckets.values()) {
          if (bucket.dropped || bucket.returned !== bucket.ids.length) continue
          if (!this.isBucketCurrent(bucket)) continue
          if (bucket.cursor === 0) {
            this.replaceEntry(bucket.path, null)
            continue
          }
          const compact = bucket.cursor < bucket.ids.length
          const committed = this.replaceEntry(bucket.path, {
            mtime: bucket.mtime,
            rows: bucket.cursor,
            q: compact
              ? bucket.q.slice(0, bucket.cursor * dimension)
              : bucket.q,
            scale: compact
              ? bucket.scale.slice(0, bucket.cursor)
              : bucket.scale,
          })
          if (!committed) {
            this.transitionToUnavailable(token)
            return
          }
        }
        const commitMs = this.monotonicNow() - commitStart
        if (!(await this.afterLoadStep(token, commitMs, false))) return
        if (!this.isTokenCurrent(token)) return
      }

      if (
        isInitialLoad &&
        this.isTokenCurrent(token) &&
        this.state === 'loading'
      ) {
        this.state = 'ready'
        this.attempts = 0
        if (this.initialLoadStartedAt !== null) {
          this.initialLoadMs = Math.max(
            0,
            this.monotonicNow() - this.initialLoadStartedAt,
          )
        }
      }
    } catch {
      if (!this.isTokenCurrent(token)) return
      this.generation += 1
      this.clearMemory()
      if (this.attempts >= NOTE_VECTOR_CACHE_MAX_ATTEMPTS) {
        this.state = 'unavailable'
        this.failedAt = null
      } else {
        this.state = 'failed'
        this.failedAt = this.now()
      }
    } finally {
      if (this.activeLoopToken === token) {
        this.activeLoopToken = null
      }
    }
  }
}
