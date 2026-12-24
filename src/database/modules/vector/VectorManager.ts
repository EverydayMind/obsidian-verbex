import { PgliteDatabase } from 'drizzle-orm/pglite'
import { backOff } from 'exponential-backoff'
import { minimatch } from 'minimatch'
import { App, MarkdownView, Notice, TFile } from 'obsidian'

import {
  LLMAPIKeyInvalidException,
  LLMAPIKeyNotSetException,
  LLMBaseUrlNotSetException,
  LLMRateLimitExceededException,
} from '../../../core/llm/exception'
import { computeTermFreq } from '../../../core/rag/bm25'
import { documentQueue } from '../../../core/rag/documentSources/extractionQueue'
import {
  isDocumentPath,
  isGeneratedSidecar,
  listIndexableSources,
  shouldIndexSource,
} from '../../../core/rag/documentSources/indexableSources'
import { extractorKey } from '../../../core/rag/documentSources/projection'
import { documentEmbeddingChunks } from '../../../core/rag/documentSources/sourceEmbedding'
import { tableEmbeddingChunks } from '../../../core/rag/documentSources/textFileParts'
import {
  isTablePath,
  isTextFilePath,
  mayEmbedTextFiles,
} from '../../../core/rag/documentSources/textFiles'
import { embeddingDestination } from '../../../core/rag/embeddingDestination'
import type { EmbeddingIndexMutation } from '../../../core/rag/embeddingIndexQueue'
import { FollowedIndex } from '../../../core/rag/followedIndex'
import {
  FullIndexApprovalRequiredError,
  type FullRunPlan,
  MIN_FULL_RUN_FILES,
} from '../../../core/rag/fullIndexGate'
import {
  LocalEmbeddingRuntimeFailedError,
  LocalEmbeddingRuntimeMissingError,
} from '../../../core/rag/localE5Runtime'
import { SourceTextReader } from '../../../core/rag/sourceTextReader'
import { DatabaseSaveException } from '../../../database/exception'
import {
  InsertEmbedding,
  SelectEmbedding,
  VectorMetaData,
} from '../../../database/schema'
import { t } from '../../../i18n'
import { runtimeTimers, yieldToWindow } from '../../../platform/runtime'
import {
  EmbeddingDbStats,
  EmbeddingModelClient,
} from '../../../types/embedding'
import { IndexProgress } from '../../../types/queryProgress'
import { coerceString } from '../../../utils/coerceString'
import { chunkArray } from '../../../utils/common/chunk-array'
import { RequestTimeoutError } from '../../../utils/llm/httpTransport'
import { StartupDiagnostics } from '../../../utils/startupDiagnostics'
import { DatabaseErrorReporter, logDatabaseError } from '../../errorReporter'

import { embeddingTextHash, textForEmbedding } from './embeddingText'
import { VectorBlocks } from './vectorBlocks'
import {
  EmbeddingIndexSummary,
  EmbeddingRowMeta,
  EmbeddingSearchMetadata,
  EmbeddingSearchScope,
  EmbeddingTextRow,
  IndexedChunkMetadata,
  IndexedChunkMetadataPage,
  VectorRepository,
} from './VectorRepository'
import { findCandidateIds } from './vectorScan'

export type IndexMutationEvent =
  | { kind: 'all'; modelId: string }
  | {
      kind: 'paths'
      modelId: string
      phase: 'deleted' | 'inserted'
      paths: readonly string[]
    }

type IndexRunLimits = {
  excludePatterns: string[]
  includePatterns: string[]
  source?: 'automatic' | 'manual'
  /** Asked before a run of the engine's own that covers most of the vault. */
  mayRunFullIndex?: (plan: FullRunPlan) => boolean
}

/** `embedText` is sent to the model in place of the stored rows of a table. */
type SourceChunk = {
  pageContent: string
  embedText?: string
  metadata: VectorMetaData
}
type PendingChunk = Omit<
  InsertEmbedding,
  'model' | 'dimension' | 'embedding'
> & { metadata: VectorMetaData & { embedHash: string }; embedText?: string }

type FileReadResult =
  | { kind: 'chunks'; chunks: PendingChunk[] }
  | { kind: 'empty'; path: string }
  | { kind: 'failed'; path: string; error: string }

const INSERT_ROWS = 100
const INDEX_SAVE_INTERVAL_MS = 5 * 60 * 1000
const FILE_READ_CONCURRENCY = 8
const COOPERATIVE_YIELD_EVERY = 8

/** Maximum time without completed embedding progress during a full rebuild. */
export const DEFAULT_EMBEDDING_REBUILD_TIMEOUT_MS = 30 * 60 * 1000

export class EmbeddingIndexAbortError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AbortError'
  }
}

export function isEmbeddingIndexAbortError(error: unknown): boolean {
  return (
    error instanceof EmbeddingIndexAbortError ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

function throwIfIndexAborted(
  signal: AbortSignal | undefined,
  timedOut = false,
) {
  if (!signal?.aborted) return
  throw new EmbeddingIndexAbortError(
    timedOut
      ? 'Embedding index rebuild timed out'
      : 'Embedding index rebuild cancelled',
  )
}

function abortable<T>(
  operation: Promise<T>,
  signal: AbortSignal | undefined,
  isTimedOut: () => boolean,
): Promise<T> {
  if (!signal) return operation
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(
        new EmbeddingIndexAbortError(
          isTimedOut()
            ? 'Embedding index rebuild timed out'
            : 'Embedding index rebuild cancelled',
        ),
      )
    }
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    operation.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: Error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

export function createIndexAbortContext(
  signal: AbortSignal | undefined,
  timeoutMs: number | undefined,
) {
  const controller = new AbortController()
  let timedOut = false
  let timeoutId: ReturnType<typeof runtimeTimers.setTimeout> | null = null

  const abort = () => {
    if (timeoutId) runtimeTimers.clearTimeout(timeoutId)
    controller.abort()
  }
  if (signal?.aborted) {
    controller.abort()
  } else {
    signal?.addEventListener('abort', abort, { once: true })
  }

  const markProgress = () => {
    if (controller.signal.aborted || timeoutMs === undefined || timeoutMs <= 0)
      return
    if (timeoutId) runtimeTimers.clearTimeout(timeoutId)
    timeoutId = runtimeTimers.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
  }
  markProgress()

  return {
    signal: controller.signal,
    get timedOut() {
      return timedOut
    },
    markProgress,
    dispose: () => {
      if (timeoutId) runtimeTimers.clearTimeout(timeoutId)
      signal?.removeEventListener('abort', abort)
    },
  }
}

export type EmbeddingErrorKind =
  | 'runtime_missing'
  | 'runtime_failed'
  | 'configuration'
  | 'authentication'
  | 'connectivity'
  | 'timeout'
  | 'rate_limit'
  | 'response_protocol'

export type EmbeddingErrorUi = 'notice' | 'error_modal'

export function embeddingErrorUi(kind: EmbeddingErrorKind): EmbeddingErrorUi {
  if (
    kind === 'runtime_missing' ||
    kind === 'runtime_failed' ||
    kind === 'configuration' ||
    kind === 'authentication' ||
    kind === 'connectivity' ||
    kind === 'timeout'
  ) {
    return 'notice'
  }
  return 'error_modal'
}

export const EMBEDDING_FAILURE_NOTICE_DURATION_MS = 5_000

export function embeddingErrorNoticeMessage(kind: EmbeddingErrorKind): string {
  return kind === 'configuration'
    ? 'Embedding model is not configured. Check the provider credentials and base URL.'
    : kind === 'authentication'
      ? 'Embedding authentication failed. Check the provider credentials.'
      : kind === 'timeout'
        ? 'Embedding server request timed out. Check that the server is running.'
        : 'Cannot connect to the embedding server. Check that the server is running.'
}

export function showEmbeddingErrorNotice(
  kind: EmbeddingErrorKind,
  error: unknown,
): void {
  if (kind === 'runtime_missing' || kind === 'runtime_failed') return
  new Notice(
    `${embeddingErrorNoticeMessage(kind)}\n${error instanceof Error ? error.message : coerceString(error)}`,
    EMBEDDING_FAILURE_NOTICE_DURATION_MS,
  )
  console.error(`[Verbex] Embedding ${kind} failure`, error)
}

export function classifyEmbeddingError(error: unknown): EmbeddingErrorKind {
  if (error instanceof LocalEmbeddingRuntimeMissingError)
    return 'runtime_missing'
  if (error instanceof LocalEmbeddingRuntimeFailedError) return 'runtime_failed'
  if (
    error instanceof LLMAPIKeyNotSetException ||
    error instanceof LLMBaseUrlNotSetException
  ) {
    return 'configuration'
  }
  if (error instanceof LLMAPIKeyInvalidException) return 'authentication'
  if (
    error instanceof LLMRateLimitExceededException ||
    errorStatus(error) === 429
  ) {
    return 'rate_limit'
  }
  if (
    error instanceof RequestTimeoutError ||
    errorName(error) === 'TimeoutError' ||
    /timed?\s*out|timeout/i.test(errorMessage(error))
  ) {
    return 'timeout'
  }
  if (
    ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN'].includes(
      errorCode(error),
    ) ||
    /fetch failed|failed to fetch|network error|network request failed|connection refused|dns/i.test(
      errorMessage(error),
    )
  ) {
    return 'connectivity'
  }
  if ([401, 403].includes(errorStatus(error) ?? -1)) return 'authentication'
  return 'response_protocol'
}

function errorRecord(error: unknown): Record<string, unknown> {
  return typeof error === 'object' && error !== null
    ? (error as Record<string, unknown>)
    : {}
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : coerceString(error ?? '')
}

function errorName(error: unknown): string {
  return error instanceof Error
    ? error.name
    : coerceString(errorRecord(error).name ?? '')
}

function errorCode(error: unknown): string {
  const record = errorRecord(error)
  const cause = errorRecord(record.cause)
  return coerceString(record.code ?? cause.code ?? '')
}

function errorStatus(error: unknown): number | undefined {
  const value = errorRecord(error).status
  return typeof value === 'number' ? value : undefined
}

export class VectorManager {
  private app: App
  private repository: VectorRepository
  private readonly vectorIndex = new FollowedIndex<
    EmbeddingModelClient,
    VectorBlocks
  >(
    async (model, inUse, previous, paths) => {
      try {
        return await VectorBlocks.read(
          this.repository,
          model,
          inUse,
          previous,
          paths,
        )
      } catch (error) {
        if (inUse()) console.warn('[Verbex] Could not load the vector index')
        throw error
      }
    },
    (a, b) => a.id === b.id && a.dimension === b.dimension,
  )
  private readonly startupDiagnostics: StartupDiagnostics | null
  private saveCallback: (() => Promise<void>) | null = null
  private flushSaveCallback: (() => Promise<void>) | null = null
  private vacuumCallback: (() => Promise<void>) | null = null
  private refreshStatisticsCallback: (() => Promise<void>) | null = null
  // Notified whenever the embedding table is mutated (indexing, deletion,
  // clearing), so derived caches such as the BM25 index can be invalidated
  // regardless of which code path triggered the mutation
  private indexMutationListeners: ((event: IndexMutationEvent) => void)[] = []
  private readonly reportedAutomaticErrors = new Set<string>()

  private async requestSave() {
    return this.runSaveCallback(this.saveCallback)
  }

  async flushSave(): Promise<boolean> {
    return this.runSaveCallback(this.flushSaveCallback)
  }

  private async runSaveCallback(callback: (() => Promise<void>) | null) {
    try {
      if (callback) {
        await callback()
        return true
      } else {
        throw new Error('No save callback set')
      }
    } catch (error) {
      if (error instanceof DatabaseSaveException) {
        return false
      }
      this.reportError(
        t('ui.main.vectorSaveTitle'),
        t('ui.main.vectorSaveMessage'),
        error instanceof Error ? error.message : 'Unknown error',
      )
      return false
    }
  }

  private async requestVacuum() {
    if (this.vacuumCallback) {
      await this.vacuumCallback()
    }
  }

  constructor(
    app: App,
    db: PgliteDatabase,
    startupDiagnostics?: StartupDiagnostics,
    private readonly reportError: DatabaseErrorReporter = logDatabaseError,
  ) {
    this.app = app
    this.repository = new VectorRepository(app, db)
    this.startupDiagnostics = startupDiagnostics ?? null
  }

  setSaveCallback(callback: () => Promise<void>) {
    this.saveCallback = callback
  }

  private openStaleListener: ((paths: string[]) => void) | null = null

  setOpenStaleListener(listener: ((paths: string[]) => void) | null): void {
    this.openStaleListener = listener
  }

  setFlushSaveCallback(callback: () => Promise<void>) {
    this.flushSaveCallback = callback
  }

  setVacuumCallback(callback: () => Promise<void>) {
    this.vacuumCallback = callback
  }

  setRefreshStatisticsCallback(callback: () => Promise<void>): void {
    this.refreshStatisticsCallback = callback
  }

  subscribeToIndexMutations(
    listener: (event: IndexMutationEvent) => void,
  ): () => void {
    this.indexMutationListeners.push(listener)
    return () => {
      this.indexMutationListeners = this.indexMutationListeners.filter(
        (l) => l !== listener,
      )
    }
  }

  private notifyIndexMutated(event: IndexMutationEvent) {
    if (event.modelId === this.vectorIndex.source?.id) {
      if (event.kind === 'paths') this.vectorIndex.markChanged(event.paths)
      else this.vectorIndex.reset()
    }
    for (const listener of this.indexMutationListeners) {
      listener(event)
    }
  }

  async performSimilaritySearch(
    queryVector: number[],
    embeddingModel: EmbeddingModelClient,
    options: {
      minSimilarity: number
      limit: number
      scope?: EmbeddingSearchScope
    },
  ): Promise<
    (Omit<SelectEmbedding, 'embedding'> & {
      similarity: number
    })[]
  > {
    return await this.repository.performSimilaritySearch(
      queryVector,
      embeddingModel,
      options,
    )
  }

  async getAllIndexedChunks(
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'embedding'>[]> {
    return await this.repository.getAllIndexedChunks(embeddingModel)
  }

  async getIndexedChunksByPaths(
    paths: readonly string[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'embedding'>[]> {
    return await this.repository.getIndexedChunksByPaths(paths, embeddingModel)
  }

  async getEmbeddingIndexSummary(
    embeddingModel: EmbeddingModelClient,
  ): Promise<EmbeddingIndexSummary> {
    return await this.repository.getEmbeddingIndexSummary(embeddingModel)
  }

  async getVectorsByFilePath(
    filePath: string,
    embeddingModel: EmbeddingModelClient,
  ): Promise<SelectEmbedding[]> {
    return await this.repository.getVectorsByFilePath(filePath, embeddingModel)
  }

  async getIndexedChunkMetadataPage(
    embeddingModel: EmbeddingModelClient,
    page: IndexedChunkMetadataPage,
  ): Promise<IndexedChunkMetadata[]> {
    return await this.repository.getIndexedChunkMetadataPage(
      embeddingModel,
      page,
    )
  }

  loadVectors(model: EmbeddingModelClient): Promise<VectorBlocks | null> {
    return this.vectorIndex
      .get(() => model)
      .then(
        (index) => index ?? null,
        () => null,
      )
  }

  async performSimilaritySearchMetadata(
    queryVector: number[],
    embeddingModel: EmbeddingModelClient,
    options: {
      minSimilarity: number
      limit: number
      scope?: EmbeddingSearchScope
    },
  ): Promise<EmbeddingSearchMetadata[]> {
    const index = await this.loadVectors(embeddingModel)
    const ids = index
      ? await findCandidateIds(index, queryVector, options)
      : null
    if (ids?.length === 0) return []
    return await this.repository.performSimilaritySearchMetadata(
      queryVector,
      embeddingModel,
      ids ? { ...options, ids } : options,
    )
  }

  async getIndexedChunksByIds(
    ids: readonly number[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'embedding'>[]> {
    return await this.repository.getIndexedChunksByIds(ids, embeddingModel)
  }

  async getVectorChunkMetadataPageByPath(
    filePath: string,
    embeddingModel: EmbeddingModelClient,
    options: {
      afterId?: number
      limit?: number
    } = {},
  ): Promise<IndexedChunkMetadata[]> {
    return await this.repository.getVectorChunkMetadataPageByPath(
      filePath,
      embeddingModel,
      options,
    )
  }

  async getVectorEmbeddingsByIds(
    ids: readonly number[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<Omit<SelectEmbedding, 'content'>[]> {
    return await this.repository.getVectorEmbeddingsByIds(ids, embeddingModel)
  }

  async getEmbeddingRowMetaByPaths(
    paths: readonly string[],
  ): Promise<EmbeddingRowMeta[]> {
    return await this.repository.getEmbeddingRowMetaByPaths(paths)
  }

  async getEmbeddingTextsByIds(
    ids: readonly number[],
  ): Promise<EmbeddingTextRow[]> {
    return await this.repository.getEmbeddingTextsByIds(ids)
  }

  /**
   * Updates the vault index. Returns true if the index changed
   * (files were re-indexed or stale vectors were deleted), so callers
   * can invalidate derived caches such as the BM25 index.
   */
  async updateVaultIndex(
    embeddingModel: EmbeddingModelClient,
    options: IndexRunLimits & {
      chunkSize: number
      chunkOverlap?: number
      chunkStrategy?: 'markdown_structure' | 'token_window'
      reindexAll?: boolean
      excludeOpenFiles?: boolean
      /** Apply only the coalesced vault mutations when supplied. */
      dirtyMutations?: readonly EmbeddingIndexMutation[]
      /** Treat partial file/chunk failures as a failed model rebuild. */
      requireComplete?: boolean
      /** Abort the operation when this signal is cancelled. */
      signal?: AbortSignal
      /** Optional inactivity limit, primarily for explicit full rebuilds. */
      timeoutMs?: number
    },
    updateProgress?: (indexProgress: IndexProgress) => void,
    onSummary?: (summary: {
      totalFiles: number
      failedFiles: number
      failedChunks: number
      saved: boolean
    }) => void,
  ): Promise<boolean> {
    const abortContext = createIndexAbortContext(
      options.signal,
      options.timeoutMs,
    )
    let completedChunks = 0
    try {
      const changed = await this.updateVaultIndexInternal(
        embeddingModel,
        { ...options, signal: abortContext.signal },
        (progress) => {
          if (progress.completedChunks > completedChunks) {
            completedChunks = progress.completedChunks
            abortContext.markProgress()
          }
          updateProgress?.(progress)
        },
        () => abortContext.timedOut,
        onSummary,
      )
      this.reportedAutomaticErrors.clear()
      return changed
    } finally {
      if (abortContext.signal.aborted) {
        await this.requestSave()
      }
      abortContext.dispose()
    }
  }

  private async updateVaultIndexInternal(
    embeddingModel: EmbeddingModelClient,
    options: IndexRunLimits & {
      chunkSize: number
      chunkOverlap?: number
      chunkStrategy?: 'markdown_structure' | 'token_window'
      reindexAll?: boolean
      excludeOpenFiles?: boolean
      /** Apply only the coalesced vault mutations when supplied. */
      dirtyMutations?: readonly EmbeddingIndexMutation[]
      /** Treat partial file/chunk failures as a failed model rebuild. */
      requireComplete?: boolean
      signal?: AbortSignal
    },
    updateProgress?: (indexProgress: IndexProgress) => void,
    isTimedOut: () => boolean = () => false,
    onSummary?: (summary: {
      totalFiles: number
      failedFiles: number
      failedChunks: number
      saved: boolean
    }) => void,
  ): Promise<boolean> {
    throwIfIndexAborted(options.signal, isTimedOut())
    const destinationOf = () =>
      embeddingDestination(documentQueue(this.app).settings, embeddingModel.id)
        .key
    const destination = destinationOf()
    this.startupDiagnostics?.mark('embedding:index:plan', {
      phase: 'start',
      reindexAll: Boolean(options.reindexAll),
      dirtyMutationCount: options.dirtyMutations?.length ?? null,
    })
    let filesToIndex: TFile[]
    let deletedStaleVectors = false
    if (options.reindexAll) {
      filesToIndex = await this.getFilesToIndex({
        embeddingModel: embeddingModel,
        excludePatterns: options.excludePatterns,
        includePatterns: options.includePatterns,
        reindexAll: true,
        excludeOpenFiles: options.excludeOpenFiles,
        signal: options.signal,
        isTimedOut,
      })
      throwIfIndexAborted(options.signal, isTimedOut())
      await this.repository.clearAllVectors(embeddingModel)
      this.notifyIndexMutated({ kind: 'all', modelId: embeddingModel.id })
      await this.flushSave()
      deletedStaleVectors = true
    } else if (options.dirtyMutations) {
      const dirtyPlan = await this.getFilesToIndexForMutations({
        mutations: options.dirtyMutations,
        excludePatterns: options.excludePatterns,
        includePatterns: options.includePatterns,
        excludeOpenFiles: options.excludeOpenFiles,
        signal: options.signal,
        isTimedOut,
      })
      throwIfIndexAborted(options.signal, isTimedOut())
      filesToIndex = dirtyPlan.filesToIndex
      deletedStaleVectors = await this.deleteIndexPaths(
        dirtyPlan.pathsToDelete,
        embeddingModel,
      )
    } else {
      deletedStaleVectors = await this.deleteVectorsForDeletedFiles(
        embeddingModel,
        options,
        isTimedOut,
      )
      throwIfIndexAborted(options.signal, isTimedOut())
      filesToIndex = await this.getFilesToIndex({
        embeddingModel,
        ...options,
        isTimedOut,
      })
    }

    throwIfIndexAborted(options.signal, isTimedOut())
    if (!options.reindexAll) {
      try {
        await this.requireApproval(embeddingModel, filesToIndex, options)
      } catch (error) {
        if (deletedStaleVectors) await this.requestSave()
        throw error
      }
    }
    if (filesToIndex.length === 0) {
      const saved = !deletedStaleVectors || (await this.requestSave())
      this.startupDiagnostics?.mark('embedding:index:plan', {
        phase: 'empty',
        deletedStaleVectors,
      })
      onSummary?.({ totalFiles: 0, failedFiles: 0, failedChunks: 0, saved })
      return deletedStaleVectors
    }

    this.startupDiagnostics?.mark('embedding:index:plan', {
      phase: 'ready',
      files: filesToIndex.length,
    })

    const readResults = await mapWithConcurrency(
      filesToIndex,
      FILE_READ_CONCURRENCY,
      (file) =>
        this.readIndexFile(
          file,
          embeddingModel,
          destination,
          options,
          isTimedOut,
        ),
    )

    throwIfIndexAborted(options.signal, isTimedOut())
    const contentChunks = readResults.flatMap((result) =>
      result.kind === 'chunks' ? result.chunks : [],
    )
    const failedFiles = readResults.filter((result) => result.kind === 'failed')
    if (!options.reindexAll) {
      const removed = await this.deleteIndexPaths(
        readResults
          .filter((result) => result.kind === 'empty')
          .map(({ path }) => path),
        embeddingModel,
      )
      deletedStaleVectors ||= removed
    }

    if (failedFiles.length > 0) {
      const errorDetails =
        `Failed to process ${failedFiles.length} file(s):\n\n` +
        failedFiles
          .map(({ path, error }) => `File: ${path}\nError: ${error}`)
          .join('\n\n')

      this.reportError(
        t('ui.main.vectorChunkTitle'),
        t('ui.main.vectorChunkMessage'),
        `[Error Log]\n\n${errorDetails}`,
      )
    }

    if (contentChunks.length === 0 && failedFiles.length > 0) {
      const saved = deletedStaleVectors && (await this.requestSave())
      onSummary?.({
        totalFiles: filesToIndex.length,
        failedFiles: failedFiles.length,
        failedChunks: 0,
        saved,
      })
      throw new Error('All files failed to process. Stopping indexing process.')
    }
    if (contentChunks.length === 0) {
      const saved = !deletedStaleVectors || (await this.requestSave())
      onSummary?.({
        totalFiles: filesToIndex.length,
        failedFiles: failedFiles.length,
        failedChunks: 0,
        saved,
      })
      return deletedStaleVectors
    }

    updateProgress?.({
      completedChunks: 0,
      totalChunks: contentChunks.length,
      totalFiles: filesToIndex.length,
    })

    let completedChunks = 0
    let insertedRows = 0
    let nextStatisticsRefresh = 2_000
    const batchChunks = batchesOfWholeFiles(contentChunks, INSERT_ROWS)
    const failedChunks: {
      path: string
      metadata: VectorMetaData
      error: string
    }[] = []
    let indexingError: unknown = null

    const EMBEDDING_BATCH_SIZE = 32
    let lastSaveAt = Date.now()
    const advanceProgress = (count: number) => {
      completedChunks += count
      updateProgress?.({
        completedChunks,
        totalChunks: contentChunks.length,
        totalFiles: filesToIndex.length,
      })
    }

    try {
      for (const [batchIndex, batchChunk] of batchChunks.entries()) {
        const firstFailureIndex = failedChunks.length
        throwIfIndexAborted(options.signal, isTimedOut())
        await yieldToMainThread()
        if (
          batchIndex > 0 &&
          Date.now() - lastSaveAt >= INDEX_SAVE_INTERVAL_MS
        ) {
          await this.flushSave()
          lastSaveAt = Date.now()
        }
        throwIfIndexAborted(options.signal, isTimedOut())
        const allowed = new Set(
          [...new Set(batchChunk.map(({ path }) => path))].filter((path) =>
            this.mayIndexPath(path, options),
          ),
        )
        const eligibleChunks = batchChunk.filter(({ path }) =>
          allowed.has(path),
        )
        if (eligibleChunks.length < batchChunk.length) {
          advanceProgress(batchChunk.length - eligibleChunks.length)
        }
        if (eligibleChunks.length === 0) continue
        // Filter out invalid chunks before sending them to the API
        const validChunks = eligibleChunks.filter((chunk) => {
          if (chunk.content.length === 0) {
            failedChunks.push({
              path: chunk.path,
              metadata: chunk.metadata,
              error: `Chunk content is empty in file: ${chunk.path}`,
            })
            return false
          }
          if (chunk.content.includes('\x00')) {
            // this should never happen because we remove null bytes from the content
            failedChunks.push({
              path: chunk.path,
              metadata: chunk.metadata,
              error: `Chunk content contains null bytes in file: ${chunk.path}`,
            })
            return false
          }
          return true
        })

        const vectors = options.reindexAll
          ? new Map<PendingChunk, number[]>()
          : await this.reuseBatchVectors(validChunks, embeddingModel)
        throwIfIndexAborted(options.signal, isTimedOut())
        const missing = validChunks.filter((chunk) => !vectors.has(chunk))
        if (vectors.size > 0) advanceProgress(vectors.size)
        let skipped = 0
        for (const pending of chunkArray(missing, EMBEDDING_BATCH_SIZE)) {
          throwIfIndexAborted(options.signal, isTimedOut())
          const subBatch = pending.filter(({ path }) =>
            this.mayIndexPath(path, options),
          )
          if (subBatch.length < pending.length) {
            const count = pending.length - subBatch.length
            skipped += count
            advanceProgress(count)
          }
          if (subBatch.length === 0) continue
          try {
            throwIfIndexAborted(options.signal, isTimedOut())
            const requestEmbeddings = () =>
              backOff(
                async () => {
                  throwIfIndexAborted(options.signal, isTimedOut())
                  for (const chunk of subBatch) {
                    if (
                      isTextFilePath(chunk.path) &&
                      (destinationOf() !== destination ||
                        !mayEmbedTextFiles(
                          documentQueue(this.app).settings,
                          embeddingModel.id,
                        ))
                    )
                      throw new EmbeddingIndexAbortError(
                        'Text file embedding consent changed',
                      )
                    if (chunk.metadata.sourceKind !== 'document') continue
                    const file = this.app.vault.getFileByPath(chunk.path)
                    const settings = documentQueue(this.app).settings
                    if (
                      !file ||
                      !shouldIndexSource(file, settings, true, this.app) ||
                      settings?.verbex.search.documents.embedConsentModelId !==
                        embeddingModel.id
                    ) {
                      throw new EmbeddingIndexAbortError(
                        'Document embedding consent changed',
                      )
                    }
                  }
                  return abortable(
                    embeddingModel.getEmbeddings(
                      subBatch.map(textForEmbedding),
                      { signal: options.signal },
                    ),
                    options.signal,
                    isTimedOut,
                  )
                },
                {
                  numOfAttempts: 8,
                  startingDelay: 2000,
                  timeMultiple: 2,
                  // Keep cancellation responsive even while waiting between
                  // rate-limit retries. The API request itself remains
                  // cancellable through the signal below.
                  maxDelay: 1000,
                  retry: (error: unknown) => {
                    if (options.signal?.aborted) return false
                    if (
                      error instanceof LLMRateLimitExceededException ||
                      (error as { status: unknown }).status === 429
                    ) {
                      updateProgress?.({
                        completedChunks,
                        totalChunks: contentChunks.length,
                        totalFiles: filesToIndex.length,
                        waitingForRateLimit: true,
                      })
                      return true
                    }
                    return false
                  },
                },
              )
            const embeddings = this.startupDiagnostics
              ? await this.startupDiagnostics.measure(
                  'embedding:index:api-batch',
                  requestEmbeddings,
                  { chunkCount: subBatch.length },
                )
              : await requestEmbeddings()

            throwIfIndexAborted(options.signal, isTimedOut())
            if (embeddings.length !== subBatch.length) {
              throw new Error(
                `Embedding response length mismatch: expected ${subBatch.length}, received ${embeddings.length}.`,
              )
            }

            subBatch.forEach((chunk, index) => {
              vectors.set(chunk, embeddings[index])
            })

            advanceProgress(subBatch.length)
          } catch (error) {
            if (options.signal?.aborted || isEmbeddingIndexAbortError(error)) {
              throw new EmbeddingIndexAbortError(
                isTimedOut()
                  ? 'Embedding index rebuild timed out'
                  : 'Embedding index rebuild cancelled',
              )
            }
            const kind = classifyEmbeddingError(error)
            if (
              kind === 'runtime_missing' ||
              kind === 'runtime_failed' ||
              kind === 'configuration' ||
              kind === 'authentication' ||
              kind === 'connectivity' ||
              kind === 'timeout'
            ) {
              throw error
            }
            for (const chunk of subBatch) {
              failedChunks.push({
                path: chunk.path,
                metadata: chunk.metadata,
                error:
                  error instanceof Error ? error.message : coerceString(error),
              })
            }
          }
        }

        if (skipped === eligibleChunks.length) continue
        if (vectors.size === 0) {
          throw new Error(
            `All chunks in batch failed to embed. Stopping indexing process. ${failedChunks[firstFailureIndex]?.error ?? ''}`,
          )
        }
        const incomplete = new Set(
          failedChunks.slice(firstFailureIndex).map(({ path }) => path),
        )
        const rows: InsertEmbedding[] = eligibleChunks.flatMap((chunk) => {
          const embedding = vectors.get(chunk)
          if (!embedding) return []
          return [
            {
              path: chunk.path,
              mtime: incomplete.has(chunk.path) ? 0 : chunk.mtime,
              content: chunk.content,
              model: embeddingModel.id,
              dimension: embeddingModel.dimension,
              embedding,
              metadata: chunk.metadata,
            },
          ]
        })
        const replace = async () => {
          throwIfIndexAborted(options.signal, isTimedOut())
          const paths = [...new Set(rows.map(({ path }) => path))].filter(
            (path) => this.mayIndexPath(path, options),
          )
          if (paths.length === 0) return
          const allowedPaths = new Set(paths)
          const eligibleRows = rows.filter(({ path }) => allowedPaths.has(path))
          await this.repository.replaceVectorsForFiles(
            paths,
            embeddingModel,
            eligibleRows,
          )
          insertedRows += eligibleRows.length
          this.notifyIndexMutated({
            kind: 'paths',
            modelId: embeddingModel.id,
            phase: 'inserted',
            paths,
          })
        }
        if (this.startupDiagnostics) {
          await this.startupDiagnostics.measure(
            'embedding:index:insert',
            replace,
            {
              vectorCount: rows.length,
            },
          )
        } else {
          await replace()
        }
        if (insertedRows >= nextStatisticsRefresh) {
          nextStatisticsRefresh = insertedRows + 2_000
          await this.refreshStatisticsCallback?.()
        }
        await yieldToMainThread()
      }
    } catch (error) {
      indexingError = error
      if (!isEmbeddingIndexAbortError(error)) {
        const kind = classifyEmbeddingError(error)
        const ui = embeddingErrorUi(kind)
        const message = errorMessage(error)
        const suppressDuplicate =
          options.source === 'automatic' &&
          this.reportedAutomaticErrors.has(message)
        if (
          options.source === 'automatic' &&
          kind !== 'runtime_missing' &&
          kind !== 'runtime_failed'
        ) {
          this.reportedAutomaticErrors.add(message)
        }
        if (!suppressDuplicate) {
          if (ui === 'notice') {
            showEmbeddingErrorNotice(kind, error)
          } else {
            const errorDetails =
              `Failed to process ${failedChunks.length} file(s):\n\n` +
              failedChunks
                .map((chunk) => `File: ${chunk.path}\nError: ${chunk.error}`)
                .join('\n\n')

            this.reportError(
              t('ui.main.vectorEmbeddingTitle'),
              t('ui.main.vectorEmbeddingMessage'),
              `[Error Log]\n\n${error instanceof Error ? error.message : coerceString(error)}\n\n${errorDetails}`,
            )
          }
        }
      }
    } finally {
      if (insertedRows >= 1_000) await this.refreshStatisticsCallback?.()
      const saved = await this.requestSave()
      onSummary?.({
        totalFiles: filesToIndex.length,
        failedFiles: failedFiles.length,
        failedChunks: failedChunks.length,
        saved,
      })
      this.startupDiagnostics?.mark('embedding:index:finished', {
        ok: indexingError === null,
        failedFiles: failedFiles.length,
        failedChunks: failedChunks.length,
      })
    }
    if (indexingError) {
      throw indexingError instanceof Error
        ? indexingError
        : new Error(coerceString(indexingError))
    }
    if (
      options.requireComplete &&
      (failedFiles.length > 0 || failedChunks.length > 0)
    ) {
      throw new Error(
        `Embedding index incomplete: ${failedFiles.length} file failure(s), ${failedChunks.length} chunk failure(s).`,
      )
    }
    return true
  }

  private async readIndexFile(
    file: TFile,
    embeddingModel: EmbeddingModelClient,
    destination: string,
    options: Parameters<typeof chunkMarkdownForEmbedding>[1] & {
      signal?: AbortSignal
    },
    isTimedOut: () => boolean,
  ): Promise<FileReadResult> {
    // A change while the file is read must look like one afterwards.
    const { path } = file
    const { mtime } = file.stat
    try {
      throwIfIndexAborted(options.signal, isTimedOut())
      const source = await new SourceTextReader(this.app).read(path)
      throwIfIndexAborted(options.signal, isTimedOut())
      // eslint-disable-next-line no-control-regex -- Strip NUL bytes before chunking.
      const content = (source?.text ?? '').replace(/\x00/g, '')
      if (
        !content.trim() ||
        (source?.kind === 'text' &&
          !mayEmbedTextFiles(
            documentQueue(this.app).settings,
            embeddingModel.id,
          ))
      )
        return { kind: 'empty', path }

      const documents: SourceChunk[] = source?.document
        ? documentEmbeddingChunks(source)
        : isTablePath(path)
          ? tableEmbeddingChunks(path, content, options.chunkSize)
          : await chunkMarkdownForEmbedding(content, options)
      if (documents.length === 0) return { kind: 'empty', path }
      const chunks = documents.map((chunk): PendingChunk => {
        const termStats = computeTermFreq(chunk.pageContent)
        const { pageContent: content, embedText } = chunk
        return {
          path,
          mtime,
          content,
          ...(embedText ? { embedText } : {}),
          metadata: {
            ...chunk.metadata,
            termFreq: termStats.termFreq,
            termLength: termStats.length,
            embedHash: embeddingTextHash(
              embeddingModel.id,
              embeddingModel.dimension,
              destination,
              textForEmbedding({ path, content, embedText }),
            ),
          },
        }
      })
      return { kind: 'chunks', chunks }
    } catch (error) {
      throwIfIndexAborted(options.signal, isTimedOut())
      if (isEmbeddingIndexAbortError(error)) throw error
      return {
        kind: 'failed',
        path,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  private async reuseBatchVectors(
    chunks: PendingChunk[],
    model: EmbeddingModelClient,
  ): Promise<Map<PendingChunk, number[]>> {
    const hashes = new Map<string, Set<string>>()
    for (const { path, metadata } of chunks) {
      let forPath = hashes.get(path)
      if (!forPath) hashes.set(path, (forPath = new Set()))
      forPath.add(metadata.embedHash)
    }
    const stored = await this.repository.getReusableVectors(hashes, model)
    const reused = new Map<PendingChunk, number[]>()
    for (const chunk of chunks) {
      const vector = stored.get(chunk.path)?.get(chunk.metadata.embedHash)
      if (vector) reused.set(chunk, vector)
    }
    return reused
  }

  /** Returns whether any of the paths had rows. */
  private async deleteIndexPaths(
    paths: string[],
    embeddingModel: EmbeddingModelClient,
  ): Promise<boolean> {
    if (
      paths.length === 0 ||
      !(await this.repository.deleteVectorsForMultipleFiles(
        paths,
        embeddingModel,
      ))
    )
      return false
    this.notifyIndexMutated({
      kind: 'paths',
      modelId: embeddingModel.id,
      phase: 'deleted',
      paths,
    })
    return true
  }

  /**
   * Stops a run that amounts to indexing the whole vault unless the user has
   * allowed it. Text files are not counted: adding them has its own question.
   */
  private async requireApproval(
    embeddingModel: EmbeddingModelClient,
    filesToIndex: readonly TFile[],
    options: IndexRunLimits,
  ): Promise<void> {
    const notes = filesToIndex.filter((file) => !isTextFilePath(file.path))
    if (!options.mayRunFullIndex || notes.length < MIN_FULL_RUN_FILES) return
    const settings = documentQueue(this.app).settings
    const total = listIndexableSources(this.app, settings, true).filter(
      (file) =>
        !isTextFilePath(file.path) &&
        this.shouldIndexFileForOptions(
          file,
          options.excludePatterns,
          options.includePatterns,
        ),
    ).length
    const indexed = await this.repository.getIndexedFilePaths(embeddingModel)
    const allowed = options.mayRunFullIndex({
      target: embeddingDestination(settings, embeddingModel.id).key,
      modelId: embeddingModel.id,
      files: notes.length,
      bytes: notes.reduce((sum, file) => sum + (file.stat.size ?? 0), 0),
      total,
      empty: indexed.length === 0,
      source: options.source ?? 'automatic',
    })
    if (!allowed) throw new FullIndexApprovalRequiredError()
  }

  async clearAllVectors(embeddingModel: EmbeddingModelClient) {
    await this.repository.clearAllVectors(embeddingModel)
    this.notifyIndexMutated({ kind: 'all', modelId: embeddingModel.id })
    await this.requestVacuum()
    await this.flushSave()
  }

  private async deleteVectorsForDeletedFiles(
    embeddingModel: EmbeddingModelClient,
    options: IndexRunLimits & { signal?: AbortSignal },
    isTimedOut: () => boolean,
  ): Promise<boolean> {
    const queue = documentQueue(this.app)
    const reader = new SourceTextReader(this.app)
    const indexedFilePaths =
      await this.repository.getIndexedFilePaths(embeddingModel)
    const eligibility = await Promise.all(
      indexedFilePaths.map(async (filePath) => {
        throwIfIndexAborted(options.signal, isTimedOut())
        const file = this.app.vault.getFileByPath(filePath)
        if (
          !file ||
          !this.shouldIndexFileForOptions(
            file,
            options.excludePatterns,
            options.includePatterns,
          )
        )
          return filePath
        try {
          if (isDocumentPath(filePath)) {
            const { state } = await reader.inspectDocument(filePath)
            throwIfIndexAborted(options.signal, isTimedOut())
            if (!this.mayIndexPath(filePath, options)) return filePath
            if (state === 'ready' || queue.isReconciling) return null
            if (state === 'missing_projection') {
              // The projection store returns null for both missing and unreadable files.
              const { adapter } = this.app.vault
              const key = queue.store.key(filePath)
              if (await adapter.exists(key)) await adapter.read(key)
            }
            return filePath
          }
          return (await isGeneratedSidecar(this.app, file, queue.settings))
            ? filePath
            : null
        } catch (error) {
          throwIfIndexAborted(options.signal, isTimedOut())
          if (isEmbeddingIndexAbortError(error)) throw error
          return null
        }
      }),
    )
    throwIfIndexAborted(options.signal, isTimedOut())
    return this.deleteIndexPaths(
      eligibility.filter((path) => path !== null),
      embeddingModel,
    )
  }

  private async getFilesToIndexForMutations({
    mutations,
    excludePatterns,
    includePatterns,
    excludeOpenFiles,
    signal,
    isTimedOut = () => false,
  }: {
    mutations: readonly EmbeddingIndexMutation[]
    excludePatterns: string[]
    includePatterns: string[]
    excludeOpenFiles?: boolean
    signal?: AbortSignal
    isTimedOut?: () => boolean
  }): Promise<{ filesToIndex: TFile[]; pathsToDelete: string[] }> {
    throwIfIndexAborted(signal, isTimedOut())
    const openFilePaths = excludeOpenFiles
      ? this.getOpenFilePaths()
      : new Set<string>()
    const filesByPath = new Map<string, TFile>()
    const pathsToDelete = new Set<string>()

    for (const mutation of mutations) {
      throwIfIndexAborted(signal, isTimedOut())
      if (mutation.type === 'remove') {
        filesByPath.delete(mutation.path)
        pathsToDelete.add(mutation.path)
        continue
      }

      const file = this.app.vault.getFileByPath(mutation.path)
      if (
        !file ||
        !this.shouldIndexFileForOptions(file, excludePatterns, includePatterns)
      ) {
        filesByPath.delete(mutation.path)
        pathsToDelete.add(mutation.path)
        continue
      }
      if (openFilePaths.has(file.path)) {
        continue
      }
      pathsToDelete.delete(file.path)
      filesByPath.set(file.path, file)
    }

    return {
      filesToIndex: [...filesByPath.values()],
      pathsToDelete: [...pathsToDelete],
    }
  }

  private async getFilesToIndex({
    embeddingModel,
    excludePatterns,
    includePatterns,
    reindexAll,
    excludeOpenFiles,
    signal,
    isTimedOut = () => false,
  }: {
    embeddingModel: EmbeddingModelClient
    excludePatterns: string[]
    includePatterns: string[]
    reindexAll?: boolean
    excludeOpenFiles?: boolean
    signal?: AbortSignal
    isTimedOut?: () => boolean
  }): Promise<TFile[]> {
    throwIfIndexAborted(signal, isTimedOut())
    let filesToIndex = listIndexableSources(
      this.app,
      documentQueue(this.app).settings,
      true,
    )

    filesToIndex = filesToIndex.filter((file) =>
      this.shouldIndexFileForOptions(file, excludePatterns, includePatterns),
    )

    const openFilePaths = excludeOpenFiles
      ? this.getOpenFilePaths()
      : new Set<string>()

    if (reindexAll) {
      return filesToIndex.filter((file) => !openFilePaths.has(file.path))
    }

    // Single query for all indexed mtimes instead of one query per file. In a
    // large vault each step here takes a tenth of a second of the window.
    await yieldToWindow()
    const indexedMtimes =
      await this.repository.getIndexedFileMtimes(embeddingModel)

    await yieldToWindow()
    const documentVersions = filesToIndex.some((file) =>
      isDocumentPath(file.path),
    )
      ? await this.repository.getIndexedDocumentVersions(embeddingModel)
      : new Map<string, string>()
    await yieldToWindow()
    const reader = new SourceTextReader(this.app)
    filesToIndex = await mapWithConcurrency(
      filesToIndex,
      FILE_READ_CONCURRENCY,
      async (file) => {
        throwIfIndexAborted(signal, isTimedOut())
        const indexedMtime = indexedMtimes.get(file.path)
        const isDocument = isDocumentPath(file.path)
        if (indexedMtime === undefined || isDocument) {
          let source
          try {
            source = await reader.read(file.path)
          } catch (error) {
            throwIfIndexAborted(signal, isTimedOut())
            if (isEmbeddingIndexAbortError(error)) throw error
            return isDocument ? null : file
          }
          throwIfIndexAborted(signal, isTimedOut())
          if (indexedMtime === undefined) {
            return source?.text.trim() ? file : null
          }
          if (!source?.document) return null
          return file.stat.mtime !== indexedMtime.max ||
            documentVersions.get(file.path) !==
              `${extractorKey(source.document)}:${source.revision}`
            ? file
            : null
        }
        return file.stat.mtime !== indexedMtime.max ||
          indexedMtime.min !== indexedMtime.max
          ? file
          : null
      },
    ).then((files) => files.filter(Boolean) as TFile[])

    const openStale = filesToIndex.filter((file) =>
      openFilePaths.has(file.path),
    )
    if (openStale.length)
      this.openStaleListener?.(openStale.map((file) => file.path))
    return filesToIndex.filter((file) => !openFilePaths.has(file.path))
  }

  private mayIndexPath(path: string, options: IndexRunLimits): boolean {
    const file = this.app.vault.getFileByPath(path)
    return (
      !!file &&
      this.shouldIndexFileForOptions(
        file,
        options.excludePatterns,
        options.includePatterns,
      )
    )
  }

  private shouldIndexFileForOptions(
    file: TFile,
    excludePatterns: string[],
    includePatterns: string[],
  ): boolean {
    if (
      !shouldIndexSource(file, documentQueue(this.app).settings, true, this.app)
    )
      return false
    if (excludePatterns.some((pattern) => minimatch(file.path, pattern))) {
      return false
    }
    return (
      includePatterns.length === 0 ||
      includePatterns.some((pattern) => minimatch(file.path, pattern))
    )
  }

  private getOpenFilePaths(): Set<string> {
    const openFilePaths = new Set<string>()
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.file) {
        openFilePaths.add(leaf.view.file.path)
      }
    })
    return openFilePaths
  }

  async getEmbeddingStats(): Promise<EmbeddingDbStats[]> {
    return await this.repository.getEmbeddingStats()
  }
}

/**
 * A run that is cut off must not leave a file half stored: its modified time
 * would match and the rest would never be added.
 */
function batchesOfWholeFiles<T extends { path: string }>(
  chunks: T[],
  size: number,
): T[][] {
  const batches: T[][] = []
  let batch: T[] = []
  for (const chunk of chunks) {
    if (batch.length >= size && batch.at(-1)?.path !== chunk.path) {
      batches.push(batch)
      batch = []
    }
    batch.push(chunk)
  }
  if (batch.length) batches.push(batch)
  return batches
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  let completed = 0
  const workerCount = Math.min(Math.max(concurrency, 1), items.length)
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await mapper(items[index], index)
      completed += 1
      if (completed % COOPERATIVE_YIELD_EVERY === 0) {
        await yieldToMainThread()
      }
    }
  })
  await Promise.all(workers)
  return results
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => runtimeTimers.setTimeout(resolve, 0))
}

export type MarkdownEmbeddingChunk = {
  pageContent: string
  metadata: {
    startLine: number
    endLine: number
  }
}

export async function chunkMarkdownForEmbedding(
  content: string,
  options: {
    chunkSize: number
    chunkOverlap?: number
    chunkStrategy?: 'markdown_structure' | 'token_window'
  },
): Promise<MarkdownEmbeddingChunk[]> {
  if (options.chunkStrategy !== 'markdown_structure') {
    return chunkMarkdownByWindow(
      content,
      options.chunkSize,
      options.chunkOverlap ?? 0,
    )
  }

  return chunkMarkdownByStructure(content, options.chunkSize)
}

/** Lightweight character window splitter; avoids pulling the full LangChain runtime. */
function chunkMarkdownByWindow(
  content: string,
  chunkSize: number,
  requestedOverlap: number,
): MarkdownEmbeddingChunk[] {
  if (!content.trim()) return []
  const size = Math.max(1, chunkSize)
  const overlap = Math.max(0, Math.min(requestedOverlap, size - 1))
  const chunks: MarkdownEmbeddingChunk[] = []
  let start = 0
  while (start < content.length) {
    const end = Math.min(content.length, start + size)
    const pageContent = content.slice(start, end).trim()
    if (pageContent) {
      const startLine = content.slice(0, start).split('\n').length
      const endLine = content.slice(0, end).split('\n').length
      chunks.push({ pageContent, metadata: { startLine, endLine } })
    }
    if (end >= content.length) break
    start = end - overlap
  }
  return chunks
}

type MarkdownBlock = {
  text: string
  startLine: number
  endLine: number
}

function chunkMarkdownByStructure(
  content: string,
  chunkSize: number,
): MarkdownEmbeddingChunk[] {
  const blocks = splitMarkdownBlocks(content)
  const chunks: MarkdownEmbeddingChunk[] = []
  let current: MarkdownBlock | null = null

  const flush = () => {
    if (!current?.text.trim()) return
    chunks.push({
      pageContent: current.text.trim(),
      metadata: {
        startLine: current.startLine,
        endLine: current.endLine,
      },
    })
    current = null
  }

  for (const block of blocks) {
    if (block.text.length > chunkSize) {
      flush()
      chunks.push(...splitLargeBlock(block, chunkSize))
      continue
    }

    if (!current) {
      current = block
      continue
    }

    if (startsWithHeading(block.text)) {
      flush()
      current = block
      continue
    }

    const joined = [current.text, block.text].join('\n\n')
    if (joined.length > chunkSize) {
      flush()
      current = block
    } else {
      current = {
        text: joined,
        startLine: current.startLine,
        endLine: block.endLine,
      }
    }
  }
  flush()
  return chunks
}

function startsWithHeading(text: string): boolean {
  return /^#{1,6}\s+/.test(text.trimStart())
}

function splitMarkdownBlocks(content: string): MarkdownBlock[] {
  const lines = content.split('\n')
  const blocks: MarkdownBlock[] = []
  let current: MarkdownBlock | null = null

  const flush = () => {
    if (!current?.text.trim()) return
    blocks.push({
      ...current,
      text: current.text.trim(),
    })
    current = null
  }

  const append = (line: string, lineNumber: number) => {
    if (!current) {
      current = {
        text: line,
        startLine: lineNumber,
        endLine: lineNumber,
      }
      return
    }
    current.text = `${current.text}\n${line}`
    current.endLine = lineNumber
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNumber = index + 1
    const trimmed = line.trim()
    if (!trimmed) {
      flush()
      continue
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      flush()
      append(line, lineNumber)
      continue
    }
    append(line, lineNumber)
  }
  flush()
  return blocks
}

function splitLargeBlock(
  block: MarkdownBlock,
  chunkSize: number,
): MarkdownEmbeddingChunk[] {
  const lines = block.text.split('\n')
  const chunks: MarkdownEmbeddingChunk[] = []
  let text = ''
  let startLine = block.startLine

  const flush = (endLine: number) => {
    if (!text.trim()) return
    chunks.push({
      pageContent: text.trim(),
      metadata: { startLine, endLine },
    })
    text = ''
    startLine = endLine + 1
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNumber = block.startLine + index
    if (line.length > chunkSize) {
      // A single line can be far longer than a chunk (one-line JSON, an
      // embedded image). Cut it by length so no chunk exceeds chunkSize.
      flush(lineNumber - 1)
      // The setting has no lower bound; a size below 1 would never advance.
      const size = Math.max(1, Math.floor(chunkSize))
      let start = 0
      while (start < line.length) {
        let end = Math.min(line.length, start + size)
        // Keep a surrogate pair (emoji, rare Han) in one piece.
        const last = line.charCodeAt(end - 1)
        if (end < line.length && last >= 0xd800 && last <= 0xdbff) {
          end += end - start > 1 ? -1 : 1
        }
        const pageContent = line.slice(start, end).trim()
        start = end
        if (!pageContent) continue
        chunks.push({
          pageContent,
          metadata: { startLine: lineNumber, endLine: lineNumber },
        })
      }
      startLine = lineNumber + 1
      continue
    }
    const next = text ? `${text}\n${line}` : line
    if (text && next.length > chunkSize) {
      flush(lineNumber - 1)
      text = line
      startLine = lineNumber
    } else {
      text = next
    }
  }
  flush(block.endLine)
  return chunks
}
