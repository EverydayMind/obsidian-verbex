import { runtimeGlobal } from '../../platform/runtime'

import { type NewJobInput, newJobBase } from './jobBase'
import { type FormatJob, type ReadyData, SHA } from './jobTypes'
import { readyJob } from './readyJob'

/** Job allocation owns binding validation; the store owns creation order. */
export function createFormatJob(
  input: NewJobInput,
  expiresAt: number,
  templateData?: ReadyData,
): FormatJob {
  if (
    !input.conversationId ||
    !input.samplePath ||
    !SHA.test(input.sampleSha256) ||
    !Number.isSafeInteger(input.apiVersion) ||
    input.apiVersion < 0
  )
    throw new Error('Invalid job binding.')
  const job: FormatJob = {
    ...input,
    kind: input.kind ?? 'sample',
    ...newJobBase(input),
    // Models copy this id by hand; a whole UUID was copied with a part missing.
    id: `fr-${runtimeGlobal().crypto.randomUUID().slice(0, 8)}`,
    expiresAt,
    measurement: null,
    status: { state: 'measuring' },
  }
  return templateData ? readyJob(job, templateData, true) : job
}
