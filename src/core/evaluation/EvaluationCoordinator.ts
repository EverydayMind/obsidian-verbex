import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import { type Ports, checkInputs, prepare, run } from './evaluationEngine'
import { newJob } from './evaluationInputs'
import {
  type Draft,
  type Input,
  type Job,
  type Rules,
  active,
  facts,
  resumable,
} from './evaluationJob'
import { defaultPaths, validPaths } from './evaluationPaths'
import { recordSheets } from './evaluationRecording'
import { confirmedValues, prepared, selectTables } from './evaluationReview'
import { StorageFailure } from './evaluationStore'

export class EvaluationCoordinator {
  private current?: Job
  private controller = new AbortController()
  private lifetime = new AbortController()
  private task = Promise.resolve()
  private unavailable = false
  readonly ready: Promise<void>
  constructor(private p: Ports) {
    this.ready = this.restore().catch(() => {
      this.unavailable = true
    })
  }
  private async restore() {
    const job = await this.p.store.recover()
    if (!job || this.lifetime.signal.aborted) return
    this.current = job
    // WP2b1 confirmations predate destination review. Never write them on load.
    if (job.state === 'confirmed' && job.drafts.length && !job.records) {
      job.state = 'awaiting_review'
      delete job.confirmed
    }
    if (job.state === 'awaiting_review')
      await defaultPaths(this.p.app, job, this.lifetime.signal)
    if (job.state === 'recording') {
      const pending = job.records?.find((r) => r.pending)
      if (pending) pending.state = 'commit_unknown'
      job.state = pending ? 'commit_unknown' : 'paused'
      job.reason = 'interrupted'
      await this.p.store.save(job, this.lifetime.signal)
    }
    if (job.state === 'running' || job.state === 'preparing') {
      job.reason = job.state === 'preparing' ? 'preparing' : 'interrupted'
      job.state = 'paused'
      await this.p.store.save(job, this.lifetime.signal)
    }
    if (active(job.state) || job.state === 'commit_unknown')
      this.p.progress(job)
  }
  get state() {
    return this.current?.state
  }
  async idle() {
    await this.ready
    await this.task
  }
  dispose() {
    this.lifetime.abort()
    this.controller.abort()
  }
  async status(id?: string) {
    await this.ready
    const job =
      id && id !== this.current?.id ? await this.p.store.read(id) : this.current
    return job
      ? facts(job)
      : { state: this.unavailable ? 'storage_failure' : 'missing' }
  }
  private async save(job: Job, signal: AbortSignal) {
    try {
      await this.p.store.save(job, signal)
      return !signal.aborted
    } catch {
      if (!signal.aborted) {
        if (job.state !== 'commit_unknown') job.state = 'paused'
        job.reason = 'storage_failure'
        // A transient replacement failure can still be recorded. Never resume implicitly.
        await this.p.store.save(job, signal).catch(() => undefined)
        if (signal.aborted) return false
        this.p.progress(job)
      }
      return false
    }
  }
  async start(input: Input, caller?: AbortSignal) {
    await this.ready
    if (this.unavailable || this.lifetime.signal.aborted || caller?.aborted)
      return this.status()
    if (this.current && active(this.current.state)) return facts(this.current)
    const job = newJob(this.p.app, input)
    this.current = job
    this.controller = new AbortController()
    return this.launch(job)
  }
  private async launch(job: Job) {
    const { signal } = this.controller
    const preparing = job.state === 'preparing'
    if (await this.save(job, signal)) {
      this.p.progress(job)
      this.task = this.execute(job, signal, preparing)
    }
    return facts(job)
  }
  private async execute(job: Job, signal: AbortSignal, preparing: boolean) {
    try {
      if (job.confirmed) await this.record(job, signal)
      else await (preparing ? prepare : run)(this.p, job, signal)
      if (job.state === 'awaiting_review')
        await defaultPaths(this.p.app, job, signal)
    } catch (error) {
      if (signal.aborted) return
      if (job.records?.some((r) => r.state === 'commit_unknown' || r.pending)) {
        job.state = 'commit_unknown'
      } else if (job.confirmed && !(error instanceof StorageFailure)) {
        if (checkInputs(this.p.app, job)) {
          job.state = 'provider_unavailable'
          job.reason = 'provider_unavailable'
        }
      } else {
        job.state =
          error instanceof StorageFailure || !preparing
            ? 'paused'
            : 'provider_unavailable'
        job.reason =
          error instanceof StorageFailure
            ? 'storage_failure'
            : preparing
              ? 'inspection_failed'
              : 'request_failed'
      }
    }
    if (signal.aborted || !(await this.save(job, signal))) return
    this.p.progress(job)
    this.reopen()
  }
  private async record(job: Job, signal: AbortSignal) {
    const valid = () =>
      checkInputs(this.p.app, job) &&
      !!job.confirmed?.every((c) => !!c.path && !isAiPrivatePath(c.path))
    const writer = await this.p.writer(job.id, signal, valid)
    signal.throwIfAborted()
    if (!valid()) {
      job.state = 'input_changed'
      job.reason ??= 'ai_private'
      return
    }
    if (
      !('ready' in writer) ||
      job.inspections.some(
        (g) => g.providerId && g.providerId !== writer.providerId,
      )
    ) {
      job.state = 'provider_unavailable'
      job.reason = 'reason' in writer ? writer.reason : 'provider_unavailable'
      return
    }
    await recordSheets(job, writer, signal, () =>
      this.p.store.save(job, signal),
    )
  }
  reopen() {
    const j = this.current
    if (
      !this.lifetime.signal.aborted &&
      j &&
      (j.state === 'awaiting_prep' || j.state === 'awaiting_review')
    )
      this.p.open(structuredClone(j))
  }
  async cancel(id: string) {
    await this.ready
    const j = this.current
    if (!j || j.id !== id || !active(j.state) || this.lifetime.signal.aborted)
      return this.status(id)
    this.controller.abort()
    j.state = 'cancelled'
    delete j.reason
    if (await this.save(j, this.lifetime.signal)) this.p.progress(j)
    return facts(j)
  }
  async resume(id: string, raise?: { calls?: number; minutes?: number }) {
    await this.ready
    const j = this.current
    if (
      !j ||
      j.id !== id ||
      !resumable(j.state) ||
      this.lifetime.signal.aborted
    )
      return this.status(id)
    this.controller = new AbortController()
    if (!checkInputs(this.p.app, j)) return this.finish(j)
    if (
      raise?.calls &&
      Number.isSafeInteger(raise.calls) &&
      raise.calls > j.rules.calls
    )
      j.rules.calls = raise.calls
    if (
      raise?.minutes &&
      Number.isFinite(raise.minutes) &&
      raise.minutes > j.rules.minutes
    )
      j.rules.minutes = raise.minutes
    delete j.reason
    if (j.confirmed) {
      j.state = 'recording'
      return this.launch(j)
    }
    if (j.drafts.length) {
      await defaultPaths(this.p.app, j, this.controller.signal)
      j.state = 'awaiting_review'
      await this.finish(j)
      this.reopen()
      return facts(j)
    }
    j.state = j.approved && prepared(j) ? 'running' : 'preparing'
    return this.launch(j)
  }
  async approve(id: string, rules: Rules) {
    const j = this.current
    if (
      !j ||
      j.id !== id ||
      j.state !== 'awaiting_prep' ||
      this.controller.signal.aborted
    )
      return false
    const copy = structuredClone(j)
    copy.rules = structuredClone(rules)
    selectTables(copy)
    copy.rules.human = structuredClone(rules.human)
    copy.rules.calls = rules.calls
    if (!prepared(copy)) return false
    if (!checkInputs(this.p.app, j)) {
      await this.finish(j)
      return false
    }
    j.tables = copy.tables
    j.rules = copy.rules
    j.approved = true
    j.state = 'running'
    await this.launch(j)
    return true
  }
  private async finish(j: Job) {
    if (await this.save(j, this.controller.signal)) this.p.progress(j)
    return facts(j)
  }
  async review(id: string, drafts: Draft[], confirm: boolean) {
    const j = this.current
    if (
      !j ||
      j.id !== id ||
      j.state !== 'awaiting_review' ||
      this.controller.signal.aborted
    )
      return false
    j.drafts = structuredClone(drafts)
    if (!confirm) return this.save(j, this.controller.signal)
    const values = confirmedValues(j, drafts)
    if (!values || !validPaths(this.p.app, j, drafts)) return false
    if (checkInputs(this.p.app, j)) {
      j.confirmed = values
      j.state = 'recording'
      await this.launch(j)
      return true
    }
    await this.finish(j)
    return !!j.confirmed
  }
}
