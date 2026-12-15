import type { ModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'
import { tool } from '../tools/toolHelper'

const entry = {
  category: 'read',
  agentCallable: true,
  workflowCallable: false,
} as const
export const rewriteRegistry = {
  rewrite_start: entry,
  rewrite_status: entry,
  rewrite_cancel: entry,
  rewrite_resume: entry,
}
const string = { type: 'string' }
const job_id = string
export function rewriteDefinitions(locale: ModelLocale) {
  return [
    tool(
      'rewrite_start',
      L(
        {
          ko: 'HWP/HWPX 문서 다듬기를 한 번 시작합니다. path는 Vault 상대 경로, guidance는 사용자 원문에 덧붙일 지시, start·end는 구간 양끝 문단의 고유한 글입니다. 기본은 표 칸 포함, 개요 제외입니다. 사람이 준비·제안·묶음별 적용을 확인합니다.',
          en: 'Start one HWP/HWPX rewrite. Use a Vault-relative path, optional supplementary guidance and unique text in the first and last paragraphs for start/end. Defaults include cells and exclude outlines. A person reviews preparation, proposals and each batch.',
        },
        locale,
      ),
      {
        path: string,
        guidance: string,
        scope: {
          type: 'object',
          properties: {
            start: string,
            end: string,
            include_cells: { type: 'boolean' },
            include_outline: { type: 'boolean' },
          },
          additionalProperties: false,
        },
      },
      ['path'],
    ),
    tool(
      'rewrite_status',
      L(
        {
          ko: '다듬기 진행 수와 적용 결과, 재개 가능 여부를 확인합니다.',
          en: 'Check rewrite counts, application results and whether the job can resume.',
        },
        locale,
      ),
      { job_id },
    ),
    tool(
      'rewrite_cancel',
      L(
        {
          ko: '사용자가 요청한 경우에만 다듬기를 취소합니다. 이미 적용된 묶음은 남습니다.',
          en: 'Cancel a rewrite only on user request. Applied batches remain.',
        },
        locale,
      ),
      { job_id },
      ['job_id'],
    ),
    tool(
      'rewrite_resume',
      L(
        {
          ko: '중단한 다듬기를 재개합니다. 사용자가 지정한 새 총 호출 수와 시간(분) 한도만 전달하세요.',
          en: 'Resume a rewrite. Supply only user-specified new total call and minute limits.',
        },
        locale,
      ),
      {
        job_id,
        raise_limits: {
          type: 'object',
          properties: {
            calls: { type: 'integer', minimum: 1 },
            minutes: { type: 'number', minimum: 0 },
          },
          additionalProperties: false,
        },
      },
      ['job_id'],
    ),
  ]
}
