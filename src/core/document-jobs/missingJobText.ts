import { L } from '../../i18n/modelText'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import type { FormatJob } from './jobTypes'

const SHOWN = 3
const KEPT = 100

type Named = Pick<FormatJob, 'id' | 'conversationId' | 'samplePath'>
type LiveJobs = { conversationJobs(conversationId: string): Named[] }

const isOpen = ({ samplePath }: Named) => !isAiPrivatePath(samplePath)

/** The jobs that are over. A receipt in the conversation goes on naming them. */
export class EndedJobs {
  private readonly jobs = new Map<string, Named>()

  add({ id, conversationId, samplePath }: Named): void {
    this.jobs.set(id, { id, conversationId, samplePath })
    const [oldest] = this.jobs.keys()
    if (this.jobs.size > KEPT) this.jobs.delete(oldest)
  }

  /** Why a call with this id cannot go on, and what to do instead. */
  refusal(id: string, conversationId: string, live: LiveJobs): Error {
    const own = [this.jobs.get(id)].find(
      (job) => job?.conversationId === conversationId && isOpen(job),
    )
    const jobs = live.conversationJobs(conversationId).filter(isOpen).reverse()
    return new Error(own ? endedText(own, jobs) : unknownText(jobs))
  }
}

/** Another job is of another sample, so only one of the same sample can take its place. */
function endedText({ id, samplePath }: Named, jobs: Named[]): string {
  const next = jobs.find((job) => job.samplePath === samplePath)
  const step = next
    ? L({
        ko: `같은 샘플의 작업 ${next.id}가 있으니 job_id만 바꿔 같은 호출을 다시 합니다.`,
        en: `There is a job of the same sample, ${next.id}: repeat the same call with that job_id.`,
      })
    : L({
        ko: 'prepare_format_reuse로 그 샘플을 다시 준비하고, 새 job_id로 같은 호출을 다시 합니다.',
        en: 'Prepare that sample again with prepare_format_reuse, then repeat the same call with the new job_id.',
      })
  return L({
    ko: `서식 작업 ${id}(샘플 ${samplePath})은 더 쓸 수 없습니다. 준비한 지 한 시간이 지났거나 샘플이 바뀌었습니다. ${step}`,
    en: `Format job ${id} (sample ${samplePath}) can no longer be used: it was prepared more than an hour ago, or its sample has changed. ${step}`,
  })
}

/**
 * A job id that this conversation does not have was mostly copied wrongly. Told only that the job is gone, the model
 * prepares everything again, so the jobs that exist are named.
 */
function unknownText(jobs: Named[]): string {
  const list = jobs
    .slice(0, SHOWN)
    .map((job) =>
      L({
        ko: `${job.id}(샘플 ${job.samplePath})`,
        en: `${job.id} (sample ${job.samplePath})`,
      }),
    )
    .join(', ')
  return list
    ? L({
        ko: `이 job_id의 서식 작업이 없습니다. 이 대화의 서식 작업은 ${list}입니다. 이 가운데 하나라면 새로 준비하지 말고 그 job_id를 그대로 넣어 같은 호출을 다시 합니다. 다른 샘플의 작업이었으면 prepare_format_reuse로 그 샘플을 다시 준비합니다.`,
        en: `There is no format job with this job_id. The format jobs of this conversation: ${list}. If it is one of these, do not prepare again: repeat the same call with its job_id, copied exactly. If the job was of another sample, prepare that sample again with prepare_format_reuse.`,
      })
    : L({
        ko: '서식 작업이 없거나 시간이 지났습니다. prepare_format_reuse로 다시 준비합니다.',
        en: 'The format job is unavailable or has expired. Prepare it again with prepare_format_reuse.',
      })
}
