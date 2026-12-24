import { App, TFile } from 'obsidian'

import { runtimeTimers } from '../../../platform/runtime'
import { VerbexSettings } from '../../../settings/schema/setting.types'

import { ChangeEvents } from './changeEvents'
import { identityMatches } from './extractionIdentity'
import { forceRetry } from './extractionInflight'
import { ExtractionRunner } from './extractionRunner'
import { sourceIdentity } from './extractionSources'
import {
  documentSettings,
  isDocumentPath,
  listDocumentSources,
  shouldIndexSource,
} from './indexableSources'
import {
  fingerprintDocument,
  relocateProjection,
  reusableProjection,
} from './projectionReuse'
import { DocumentProjectionStore } from './projectionStore'
import { ReconcileWorklist } from './reconcileWorklist'
import { DocumentProjection } from './types'

/** One extraction at a time; timed-out work must settle before the next parse. */
export class DocumentExtractionQueue {
  readonly store: DocumentProjectionStore
  settings?: VerbexSettings
  lastReconcile: string | null = null
  private worklist = new ReconcileWorklist()
  get progress() {
    return this.worklist.progress
  }
  get isReconciling(): boolean {
    return !this.disposed && this.worklist.isReconciling
  }
  /**
   * True when no check is under way and every document has its stored copy. A
   * sync program or the user can remove copies while Obsidian is open.
   */
  async isSettled(): Promise<boolean> {
    if (this.isReconciling) return false
    for (const { path } of listDocumentSources(this.app, this.settings))
      if (!(await this.app.vault.adapter.exists(this.store.key(path))))
        return false
    return true
  }
  private reusable = new Map<string, DocumentProjection>()
  readonly runner: ExtractionRunner
  private events = new ChangeEvents()
  subscribe = (listener: () => void) => this.events.subscribe(listener)
  notify = () => this.events.notify()
  private disposed = false
  constructor(readonly app: App) {
    this.store = new DocumentProjectionStore(app)
    this.runner = new ExtractionRunner(app, this.store, this.notify)
  }

  configure(settings: VerbexSettings) {
    this.settings = settings
  }
  dispose() {
    this.disposed = true
    this.runner.dispose()
  }

  enqueue(
    file: TFile,
    force = false,
    ocr: 'off' | 'candidates' = 'off',
  ): Promise<void> {
    if (
      ocr === 'candidates' &&
      documentSettings(this.settings).ocr !== 'manual'
    )
      return Promise.reject(new Error('Manual OCR is disabled'))
    return this.runner.serial(() => this.extract(file, force, ocr))
  }

  async reconcile(forceFailed = false): Promise<void> {
    await this.reconcileSlice(Infinity, forceFailed, true)
  }

  async reconcileSlice(
    budgetMs: number,
    forceFailed = false,
    restart = false,
  ): Promise<boolean> {
    await this.runner.recover()
    const done = await this.worklist.slice(
      () => listDocumentSources(this.app, this.settings),
      budgetMs,
      restart,
      async (file) => {
        const previous = await this.store.read(file.path)
        if (previous?.sourceSha256)
          this.reusable.set(previous.sourceSha256, previous)
        await this.enqueue(file, forceRetry(previous, forceFailed))
      },
      () => this.disposed,
    )
    if (done) this.lastReconcile = new Date().toISOString()
    return done
  }

  async stats(): Promise<Record<string, number>> {
    return this.store.counts(
      listDocumentSources(this.app, this.settings).map((file) => file.path),
    )
  }

  private async extract(
    file: TFile,
    force: boolean,
    ocr: 'off' | 'candidates',
  ): Promise<void> {
    if (
      this.disposed ||
      !shouldIndexSource(file, this.settings) ||
      !isDocumentPath(file.path)
    )
      return
    const path = file.path
    const stamp = { mtime: file.stat.mtime, size: file.stat.size }
    const previous = await this.store.read(path)
    const { source } = this.runner.resolve(path)
    if (source.kind === 'conflict') return // nothing indexed, projections stay
    const identity = sourceIdentity(source)
    const chunkSize = this.settings?.ragOptions.chunkSize ?? 1000
    if (
      !force &&
      previous &&
      previous.sourceStamp.mtime === stamp.mtime &&
      previous.sourceStamp.size === stamp.size &&
      previous.chunkSize === chunkSize &&
      previous.status !== 'extractor_unavailable' &&
      identityMatches(previous, identity)
    )
      return
    let sourceHash = ''
    if (
      stamp.size <= 100 * 1024 * 1024 &&
      (force || stamp.size <= documentSettings(this.settings).autoMaxBytes)
    ) {
      sourceHash = await fingerprintDocument(this.app, file).catch(() => '')
      const candidate =
        previous?.sourceSha256 === sourceHash
          ? previous
          : this.reusable.get(sourceHash)
      if (reusableProjection(candidate, identity, chunkSize, force, ocr)) {
        if (
          this.disposed ||
          file.path !== path ||
          !this.app.vault.getFileByPath(path) ||
          file.stat.mtime !== stamp.mtime ||
          file.stat.size !== stamp.size
        )
          return
        await this.store.write(relocateProjection(candidate, path, stamp))
        this.notify()
        return
      }
    }
    await this.runner.run({
      file,
      path,
      stamp,
      source,
      previous,
      force,
      chunkSize,
      sourceHash,
      ocr,
      tooLarge:
        !force && stamp.size > documentSettings(this.settings).autoMaxBytes,
      maxPages: () => documentSettings(this.settings).autoMaxPages,
      allowed: () => shouldIndexSource(file, this.settings),
      publish: async (projection) => {
        await this.store.write(projection)
        if (projection.sourceSha256)
          this.reusable.set(projection.sourceSha256, projection)
        this.notify()
        await new Promise<void>((resolve) =>
          runtimeTimers.setTimeout(resolve, 0),
        )
      },
    })
  }
}

const queues = new WeakMap<App, DocumentExtractionQueue>()
export function documentQueue(app: App): DocumentExtractionQueue {
  const queue = queues.get(app) ?? new DocumentExtractionQueue(app)
  queues.set(app, queue)
  return queue
}
