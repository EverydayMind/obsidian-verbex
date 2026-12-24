import type { App, TFile } from 'obsidian'

import { sameSource, stampSource } from './extractionIdentity'
import { ExtractionInflight } from './extractionInflight'
import { deadlineExtraction } from './extractionRequest'
import { prepareExtractionResult } from './extractionResult'
import {
  type ExtractionSource,
  extractWithSource,
  resolveExtractionSource,
  sourceIdentity,
  sourcePluginId,
} from './extractionSources'
import { buildProjection } from './projection'
import type { DocumentProjectionStore } from './projectionStore'
import type { DocumentProjection, IndexTextResult } from './types'

type Run = {
  file: TFile
  path: string
  stamp: DocumentProjection['sourceStamp']
  source: ExtractionSource
  previous: DocumentProjection | null
  chunkSize: number
  force: boolean
  sourceHash: string
  ocr: 'off' | 'candidates'
  tooLarge?: boolean
  maxPages(): number
  allowed(): boolean
  publish?(projection: DocumentProjection): Promise<void>
  signal?: AbortSignal
}

/** Owned by documentQueue(app). A timeout never releases the parser early. */
export class ExtractionRunner {
  private tail = Promise.resolve()
  private unsettled = Promise.resolve()
  private lifetime = new AbortController()
  private inflight: ExtractionInflight
  constructor(
    private app: App,
    store: DocumentProjectionStore,
    onRecovered?: () => void,
  ) {
    this.inflight = new ExtractionInflight(app, store, onRecovered)
  }
  get disposed() {
    return this.lifetime.signal.aborted
  }
  dispose() {
    this.lifetime.abort()
  }
  recover() {
    return this.inflight.recoverOnce()
  }
  resolve(path: string, legacy = true) {
    return resolveExtractionSource(this.app, path, legacy)
  }
  serial<T>(task: () => Promise<T>) {
    const work = this.tail.then(async () => {
      await this.recover()
      await this.unsettled
      return task()
    })
    this.tail = work.then(
      () => {},
      () => {},
    )
    return work
  }

  /** Call inside serial. Without a publisher, crash recovery only clears the marker. */
  async run(input: Run): Promise<DocumentProjection | undefined> {
    const {
      file,
      path,
      stamp,
      source,
      previous,
      chunkSize,
      ocr,
      force,
      sourceHash,
      signal,
    } = input
    const identity = sourceIdentity(source)
    const plugin = sourcePluginId(source)
    const valid = () =>
      !this.disposed &&
      !signal?.aborted &&
      file.path === path &&
      !!this.app.vault.getFileByPath(path) &&
      file.stat.mtime === stamp.mtime &&
      file.stat.size === stamp.size &&
      input.allowed()
    if (!input.publish && (!valid() || source.kind !== 'provider')) return
    const token = input.tooLarge
      ? undefined
      : await this.inflight.write(
          path,
          stamp,
          chunkSize,
          plugin,
          identity,
          ocr,
          !input.publish,
        )
    const control = new AbortController()
    const abort = () => control.abort()
    try {
      if (this.disposed || (!input.publish && !valid())) return
      this.lifetime.signal.addEventListener('abort', abort)
      signal?.addEventListener('abort', abort)
      const request = input.tooLarge
        ? Promise.resolve<IndexTextResult>({
            status: 'too_large_auto',
            message: 'Manual extraction required',
          })
        : extractWithSource(this.app, source, path, control.signal, ocr)
      const response = await deadlineExtraction(request, control)
      this.unsettled = response.settled
      if (!valid()) return
      const result = prepareExtractionResult(
        response.result,
        previous,
        stamp,
        force,
        input.maxPages(),
        sourceHash,
      )
      if (!result) return
      const unchanged =
        result.status === 'ok' &&
        previous?.status === 'ok' &&
        previous.sourceSha256 === result.sourceSha256 &&
        previous.chunkSize === chunkSize &&
        sameSource(previous, result.extractor, plugin)
      const projection = unchanged
        ? { ...previous, sourceStamp: stamp }
        : buildProjection(path, stamp, result, chunkSize)
      projection.sourceSha256 = sourceHash || projection.sourceSha256
      stampSource(projection, plugin, identity)
      await input.publish?.(projection)
      return projection
    } finally {
      this.lifetime.signal.removeEventListener('abort', abort)
      signal?.removeEventListener('abort', abort)
      if (token)
        this.unsettled = this.inflight.clearWhenSettled(this.unsettled, token)
    }
  }
}
