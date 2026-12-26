import { draftStructure } from '../../core/document-jobs/decompose/draftStructure'
import { headingObservationGuidance } from '../../core/document-jobs/decompose/headingObservations'
import {
  levelsAsRoles,
  levelsAsRolesGuidance,
} from '../../core/document-jobs/decompose/levelsAsRoles'
import { markdownParagraphs } from '../../core/document-jobs/decompose/markdownFacts'
import type { FormatJob } from '../../core/document-jobs/jobTypes'
import type { AfterApplyResult } from '../../core/tools/localChangePreparation'
import { L } from '../../i18n/modelText'

import { documentJobFileBytes } from './documentJobFileHash'
import { documentJobGlyphFacts } from './documentJobGlyphFacts'
import type { HostContext } from './editorActions'

const SHOWN = 10

export async function structureFact(
  context: HostContext,
  job: FormatJob,
  path: string,
  signal?: AbortSignal,
): Promise<Exclude<AfterApplyResult, string>> {
  if (job.status.state !== 'ready')
    return { text: '', observation: { structure: 'unavailable' } }
  try {
    const text = new TextDecoder().decode(
      await documentJobFileBytes(context, path),
    )
    signal?.throwIfAborted()
    const structure = draftStructure(
      text,
      job.status.data.draftContract,
      job.status.data.rolePrefixes,
      job.status.data.roleMarks,
    )
    const result = structure.draft_structure
    if (!result) return { text: '', observation: { structure: 'unavailable' } }
    const lines = documentJobGlyphFacts(
      text,
      job.status.data.rolePrefixes,
      job.status.data.roleMarks,
    )
    const headingGuidance = headingObservationGuidance(
      result.headingKeysWithoutTemplate,
    )
    if (headingGuidance) lines.push(headingGuidance)
    const hasIssues = !!structure.draft_structure_guidance
    if (result.markdownListItems)
      lines.push(
        L({
          ko: `Markdown 목록 ${result.markdownListItems}개. v2 초안은 목록 대신 제목 단계와 역할 지시로 씁니다.`,
          en: `${result.markdownListItems} Markdown list items. Use heading levels and role directives instead of lists in v2 drafts.`,
        }),
      )
    const levels = levelsAsRoles(
      markdownParagraphs(text),
      Object.keys(job.status.data.draftContract.roles ?? {}),
    )
    if (levels.length) lines.push(levelsAsRolesGuidance(levels))
    const unknown = result.unknownRoleDirectives.filter(
      (e) => !levels.some((m) => m.line === e.line),
    )
    if (unknown.length) {
      const shown = unknown.slice(0, SHOWN)
      const more = unknown.length > SHOWN ? ' …' : ''
      lines.push(
        L({
          ko: `이 작업에 없는 역할 지시 ${unknown.length}개(${shown.map((e) => `${e.name}·${e.line}행`).join(', ')}${more}). roles에 있는 역할만 씁니다.`,
          en: `${unknown.length} role directives absent from this job (${shown.map((e) => `${e.name}·line ${e.line}`).join(', ')}${more}). Use only roles listed in roles.`,
        }),
      )
    }
    const factText = lines.length
      ? [
          L({
            ko: '[초안 구조 사실] 쓰기 뒤 다시 읽은 파일 기준:',
            en: `[Draft structure facts] Based on the file read back after writing:`,
          }),
          ...lines,
          ...(hasIssues
            ? [
                L({
                  ko: '고치려면 같은 draft_path에 다시 쓴 뒤 produce_format_reuse를 호출합니다.',
                  en: `To correct it, rewrite the same draft_path, then call produce_format_reuse.`,
                }),
              ]
            : []),
        ].join('\n')
      : ''
    return {
      text: factText,
      observation: { structure: hasIssues ? 'issues' : 'clean' },
    }
  } catch {
    signal?.throwIfAborted()
    return { text: '', observation: { structure: 'unavailable' } }
  }
}
