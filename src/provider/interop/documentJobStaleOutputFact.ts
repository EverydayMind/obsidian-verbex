import type { DocumentJobStore } from '../../core/document-jobs/jobStore'
import type { FormatJob } from '../../core/document-jobs/jobTypes'
import type { Written } from '../../core/document-jobs/productionStore'
import { L } from '../../i18n/modelText'
import { isAiPrivatePath } from '../../security/aiPrivatePaths'

import { MAX_COMMIT_BYTES } from './commitProtocol'
import { documentJobFileHash } from './documentJobFileHash'
import type { HostContext } from './editorActions'

/** A document already made from the draft that was just edited does not have the edit; say so, with the call. */
export async function staleOutputFact(
  context: HostContext,
  store: DocumentJobStore,
  jobs: readonly FormatJob[],
  path: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const written = jobs.flatMap((job) => store.productions.written(job.id))
  const ofDraft = ({ key }: Written) =>
    context.vaultPath(key.draftPath) === path
  const outputs = new Set(
    written.filter(ofDraft).map(({ key }) => key.outputPath),
  )
  if (!outputs.size) return
  const { adapter } = context.app.vault
  const missing = async (file: string) => (await adapter.stat(file)) === null
  const facts: string[] = []
  try {
    const draft = await documentJobFileHash(context, path)
    for (const output of outputs) {
      signal?.throwIfAborted()
      if (isAiPrivatePath(output) || (await missing(output))) continue
      const now = await documentJobFileHash(context, output, MAX_COMMIT_BYTES)
      const versions = written
        .filter(({ key }) => key.outputPath === output)
        .reverse()
      // Undoing a save brings an earlier version back, and that one may be of another draft.
      const there = versions.find(({ sha256 }) => sha256 === now)
      const version = there ?? versions[0]
      if (!ofDraft(version) || version.key.draftSha256 === draft) continue
      const { jobId, draftPath } = version.key
      const call = (output_path: string) =>
        JSON.stringify({ job_id: jobId, draft_path: draftPath, output_path })
      if (there) {
        facts.push(
          L({
            ko: `[서식 작업] 이 파일은 작업 ${jobId}의 초안입니다. 이 초안으로 만든 \`${output}\`에는 방금 고친 내용이 아직 없습니다. 그 파일에도 반영하려면 produce_format_reuse를 다시 호출합니다: ${call(output)} 만든 뒤 바뀌지 않은 파일이면 그 자리에서 바꿔 씁니다.`,
            en: `[Format job] This file is the draft for job ${jobId}. \`${output}\`, made from it, does not have this edit yet. To bring it up to date, call produce_format_reuse again: ${call(output)} A file that has not changed since it was made is replaced in place.`,
          }),
        )
        continue
      }
      let free = output
      for (let n = 2; n < 100 && !(await missing(free)); n++)
        free = output.replace(/(?=\.[^./]+$)/, `-${n}`)
      facts.push(
        L({
          ko: `[서식 작업] 이 파일은 작업 ${jobId}의 초안입니다. 이 초안으로 만든 \`${output}\`은 만든 뒤에 바뀌었습니다. 초안에 없는 내용이 있을 수 있어 produce_format_reuse는 그 파일을 바꿔 쓰지 않습니다. 고친 초안으로 새 파일을 만들려면 이렇게 호출합니다: ${call(free)}`,
          en: `[Format job] This file is the draft for job ${jobId}. \`${output}\`, made from it, has changed since. It may hold text that the draft lacks, so produce_format_reuse does not replace it. To make a new file from the corrected draft, call: ${call(free)}`,
        }),
      )
    }
  } catch {
    signal?.throwIfAborted()
  }
  return facts.join('\n') || undefined
}
