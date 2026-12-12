import type { FormatJob } from '../../core/document-jobs/jobTypes'

import {
  chooseDocumentJobBody,
  revalidateBodyChoiceJob,
} from './documentJobBodyChoice'
import { invalidPrepare } from './documentJobPrepareFacts'
import type { NativeHostOptions } from './hostOptions'

export type ChoiceSource = 'rule' | 'user' | 'model'

type Turn = {
  finish: (
    job: FormatJob,
    chosenBy: ChoiceSource,
    option?: string,
  ) => Promise<FormatJob>
  load: (jobId: string) => Promise<FormatJob[]>
  signal?: AbortSignal
}

/**
 * Who answers a job's body question. The person goes first and is asked once
 * per job; a turn that only looks like it needs the job leaves the question
 * until something uses the job.
 */
export class DocumentJobChoiceOrder {
  private readonly unasked = new Set<string>()

  constructor(private readonly options: NativeHostOptions) {}

  isUnasked(jobId: string): boolean {
    return this.unasked.has(jobId) && !!this.options.documentJobBodyChoice
  }

  /** A job prepared from a sample: ask now, or leave the question. */
  async prepared(
    job: FormatJob,
    turn: Turn & { askHuman: boolean },
  ): Promise<FormatJob> {
    const measured =
      job.status.state === 'awaiting_choice'
        ? job
        : await turn.finish(job, 'rule')
    if (measured.status.state !== 'awaiting_choice') return measured
    if (!turn.askHuman) {
      this.unasked.add(measured.id)
      return measured
    }
    const picked = await this.ask(measured, turn)
    return picked?.option
      ? turn.finish(picked.job, 'user', picked.option)
      : measured
  }

  /** The model's answer stands unless the person, not yet asked, picks another. */
  async answered(
    job: FormatJob,
    option: string,
    turn: Turn,
  ): Promise<FormatJob> {
    if (!this.isUnasked(job.id)) return turn.finish(job, 'model', option)
    const picked = await this.ask(job, turn)
    turn.signal?.throwIfAborted()
    if (!picked) invalidPrepare([{ field: 'job_id', problem: 'unknown_job' }])
    const finished = picked.option
      ? await turn.finish(picked.job, 'user', picked.option)
      : await turn.finish(picked.job, 'model', option)
    this.unasked.delete(job.id)
    return finished
  }

  /** A later turn that clearly wants this job: ask now, once. */
  async reused(job: FormatJob, turn: Turn): Promise<FormatJob> {
    const picked = await this.ask(job, turn)
    turn.signal?.throwIfAborted()
    const finished = picked?.option
      ? await turn.finish(picked.job, 'user', picked.option)
      : job
    this.unasked.delete(job.id)
    return finished
  }

  /** The job as it stands after the dialog; undefined when it no longer holds. */
  private async ask(
    job: FormatJob,
    turn: Turn,
  ): Promise<{ job: FormatJob; option: string | null } | undefined> {
    const chooser = this.options.documentJobBodyChoice
    if (!chooser) return { job, option: null }
    const option = await chooseDocumentJobBody(job, chooser, turn.signal)
    const current = await revalidateBodyChoiceJob(
      () => turn.load(job.id),
      turn.signal,
    )
    return current && { job: current, option }
  }
}
