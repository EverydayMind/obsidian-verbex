import { locateDraftFrontmatter } from '../../core/document-jobs/draftFrontmatter'
import type { DocumentJobStore } from '../../core/document-jobs/jobStore'
import type { FormatJob } from '../../core/document-jobs/jobTypes'
import type { AfterApplyResult } from '../../core/tools/localChangePreparation'
import { L } from '../../i18n/modelText'

import { documentJobFileBytes } from './documentJobFileHash'
import { documentJobOverlapFact } from './documentJobOverlapFact'
import { draftCorrection } from './documentJobPartsFact'
import { renamedDraftArguments } from './documentJobRenamedDraft'
import type { HostContext } from './editorActions'

/** True when the file says in its own frontmatter that it is a draft in the job's dialect. */
async function namesTheDialect(
  context: HostContext,
  job: FormatJob,
  path: string,
): Promise<boolean> {
  if (job.status.state !== 'ready') return false
  const { dialect } = job.status.data.draftContract
  const found = locateDraftFrontmatter(
    new TextDecoder().decode(await documentJobFileBytes(context, path)),
  )
  return (
    typeof dialect === 'string' &&
    found.state === 'simple' &&
    found.values['hwpx-dialect'] === dialect
  )
}

/**
 * A draft written under a name of its own, as when the person names the new document: the path to
 * pass on, and the same facts about the draft that a draft at the prepared path gets.
 */
export async function otherDraftFact(
  context: HostContext,
  store: DocumentJobStore,
  jobs: FormatJob[],
  path: string,
  signal?: AbortSignal,
): Promise<AfterApplyResult | undefined> {
  const candidates: FormatJob[] = []
  for (const job of jobs) {
    signal?.throwIfAborted()
    if (job.status.state !== 'ready' || store.hasProduction(job.id)) continue
    try {
      const { draftPath } = job.status.data
      if ((await context.app.vault.adapter.stat(draftPath)) === null)
        candidates.push(job)
    } catch {
      signal?.throwIfAborted()
    }
  }
  signal?.throwIfAborted()
  if (candidates.length !== 1) return
  const job = candidates[0]
  const facts = (await namesTheDialect(context, job, path).catch(() => false))
    ? await documentJobOverlapFact(context, job, path, signal)
    : undefined
  const flawed = draftCorrection(facts?.observation) !== ''
  const next = JSON.stringify(renamedDraftArguments(job, path))
  const where = L({
    ko: `[서식 작업] 방금 쓴 \`${path}\`는 서식 작업 ${job.id}의 초안 경로가 아닙니다. 이 문서가 그 작업의 초안이라면 ${flawed ? '아래 사실을 고친 뒤' : '다시 쓰지 말고'} produce_format_reuse의 draft_path에 이 경로를 넘기세요. output_path의 파일 이름도 같은 이름으로 맞춥니다: ${next}`,
    en: `[Format job] The file just written, \`${path}\`, is not the draft path for format job ${job.id}. If this is that job's draft, ${flawed ? 'correct what the facts below name, then' : 'do not write it again;'} pass this path as draft_path to produce_format_reuse. Match the output_path file name to the same name: ${next}`,
  })
  return facts?.text
    ? { text: `${where}\n${facts.text}`, observation: facts.observation }
    : where
}
