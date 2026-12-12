import type { App } from 'obsidian'

import { baseFontPt } from '../../core/document-jobs/baseFont'
import { DocumentJobStore } from '../../core/document-jobs/jobStore'
import type { FormatJob } from '../../core/document-jobs/jobTypes'
import { validDocumentJobs } from '../../core/document-jobs/validJobs'

import { copyJson } from './descriptorReader'
import { jobBodyRef, validateDocumentJobChoice } from './documentJobBodyChoice'
import {
  type ChoiceSource,
  DocumentJobChoiceOrder,
} from './documentJobChoiceOrder'
import { documentJobFileHash } from './documentJobFileHash'
import {
  invalidPrepare,
  requirePrepareRequest,
} from './documentJobPrepareFacts'
import { finishDocumentJob } from './documentJobPrepareFinish'
import { recordPreparedDecomposition } from './documentJobPrepareReady'
import { rememberDocumentJobRequest } from './documentJobRequestContext'
import { jobStatusResult } from './documentJobStatus'
import type { HostContext } from './editorActions'
import type { NativeHostOptions } from './hostOptions'
import type { JsonObject } from './protocol'
import { startPreparedDocumentJob } from './startPreparedDocumentJob'

export type PrepareRequest =
  | { sample_path: string; output_name?: string; base_font_pt?: number }
  | { job_id: string; choices: [{ question: 'body'; option: string }] }

export { InvalidDocumentJobPrepareRequest } from './documentJobPrepareFacts'

/** Host service: requests are copied and validated before any file access. */
export class DocumentJobPrepare {
  private readonly busy = new Set<string>()
  private readonly choices: DocumentJobChoiceOrder
  rememberRequest(conversationId: string, request: string): void {
    rememberDocumentJobRequest(this, conversationId, request)
  }
  constructor(
    private readonly app: App,
    private readonly host: HostContext,
    private readonly options: NativeHostOptions,
    readonly store = new DocumentJobStore(),
  ) {
    this.choices = new DocumentJobChoiceOrder(options)
  }

  currentBaseFontPt(): number {
    return baseFontPt(this.options.documentJobBaseFontPt?.())
  }

  async byteHash(path: string): Promise<string> {
    return documentJobFileHash(this.host, this.host.vaultPath(path))
  }

  private validJobs(
    conversationId: string,
    jobId?: string,
    signal?: AbortSignal,
  ) {
    return validDocumentJobs({
      store: this.store,
      conversationId,
      jobId,
      hash: (path) => this.byteHash(path),
      signal,
    })
  }

  async prepare(
    request: PrepareRequest,
    conversationId: string,
    signal?: AbortSignal,
    { askHuman = true }: { askHuman?: boolean } = {},
  ): Promise<JsonObject> {
    if (!conversationId) throw new Error('Conversation is required.')
    const safe = copyJson(request, {
      maxDepth: 8,
      maxNodes: 100,
      maxBytes: 32 * 1024,
    })
    request = await requirePrepareRequest(safe, (jobId) =>
      this.validJobs(conversationId, jobId, signal),
    )
    const job =
      'sample_path' in request
        ? await startPreparedDocumentJob({
            host: this.host,
            options: this.options,
            store: this.store,
            request,
            conversationId,
            baseFontPt: this.currentBaseFontPt(),
            signal,
          })
        : (await this.validJobs(conversationId, request.job_id, signal))[0]
    if (!job) invalidPrepare([{ field: 'job_id', problem: 'unknown_job' }])
    if ('choices' in request)
      validateDocumentJobChoice(job, request.choices[0].option)
    if (job.status.state === 'blocked' || job.status.state === 'ready')
      return jobStatusResult(job, this.host)
    const turn = this.turn(conversationId, signal)
    const result = await this.exclusive(job, () =>
      'choices' in request
        ? this.choices.answered(job, request.choices[0].option, turn)
        : this.choices.prepared(job, { ...turn, askHuman }),
    )
    return jobStatusResult(result, this.host)
  }

  /** Asks about a job whose question was left open; otherwise the job as it is. */
  async askUnasked(job: FormatJob, signal?: AbortSignal): Promise<FormatJob> {
    if (!this.choices.isUnasked(job.id) || this.busy.has(job.id)) return job
    return this.exclusive(job, () =>
      this.choices.reused(job, this.turn(job.conversationId, signal)),
    )
  }

  private async exclusive<T>(job: FormatJob, run: () => Promise<T>) {
    if (this.busy.has(job.id)) throw new Error('Job is busy; retry prepare.')
    this.busy.add(job.id)
    try {
      return await run()
    } finally {
      this.busy.delete(job.id)
    }
  }

  private turn(conversationId: string, signal?: AbortSignal) {
    return {
      signal,
      load: (jobId: string) => this.validJobs(conversationId, jobId, signal),
      finish: async (
        job: FormatJob,
        chosenBy: ChoiceSource,
        option?: string,
      ) => {
        const ready = await finishDocumentJob({
          app: this.app,
          host: this.host,
          options: this.options,
          store: this.store,
          job,
          bodyRef: jobBodyRef(job, option),
          chosenBy,
          selectedOption: option,
          signal,
          byteHash: (path) => this.byteHash(path),
        })
        recordPreparedDecomposition(this, this.store, ready, conversationId)
        return ready
      },
    }
  }
}
