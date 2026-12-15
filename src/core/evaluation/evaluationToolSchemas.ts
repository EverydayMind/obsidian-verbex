import type { ModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'
import { tool } from '../tools/toolHelper'

const entry = {
  category: 'read',
  agentCallable: true,
  workflowCallable: false,
} as const
export const evaluationRegistry = {
  evaluation_start: entry,
  evaluation_status: entry,
  evaluation_cancel: entry,
  evaluation_resume: entry,
}
const string = { type: 'string' }
const job_id = string
const array = (properties: Record<string, unknown>) => ({
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  },
})
export function evaluationDefinitions(locale: ModelLocale) {
  return [
    tool(
      'evaluation_start',
      L(
        {
          ko: '평가표 작업에 한 번 호출하세요. 이후 작업은 자동으로 이어지며 준비와 결과는 사람이 확인합니다. Vault 상대 경로와 사용자 지침 원문을 전달하세요.',
          en: 'Call once for evaluation sheets. The job continues automatically with human preparation and review. Supply Vault-relative paths and verbatim user guidance.',
        },
        locale,
      ),
      {
        sheets: array({
          candidate: {
            ...string,
            description: L(
              {
                ko: 'candidates의 name과 일치하는 후보 이름.',
                en: 'Candidate name matching candidates[].name.',
              },
              locale,
            ),
          },
          path: {
            ...string,
            description: L(
              {
                ko: '이 후보의 점수를 적을 HWP/HWPX 평가표의 Vault 상대 경로.',
                en: 'Vault-relative path to the HWP/HWPX sheet for this candidate’s scores.',
              },
              locale,
            ),
          },
        }),
        candidates: array({
          name: {
            ...string,
            description: L(
              {
                ko: '평가할 후보 이름.',
                en: 'Name of the candidate to evaluate.',
              },
              locale,
            ),
          },
          sources: {
            type: 'array',
            minItems: 1,
            items: string,
            description: L(
              {
                ko: '이 후보의 제안서 등 평가 근거 문서의 Vault 상대 경로 목록.',
                en: 'Vault-relative paths to evidence for this candidate, such as their proposal.',
              },
              locale,
            ),
          },
        }),
        criteria_source: {
          ...string,
          description: L(
            {
              ko: '평가 기준 문서의 Vault 상대 경로. 없으면 생략하세요.',
              en: 'Vault-relative path to the evaluation criteria document. Omit if unavailable.',
            },
            locale,
          ),
        },
        guidance: {
          ...string,
          description: L(
            {
              ko: '사용자가 말한 평가 지침 원문.',
              en: 'The user’s verbatim evaluation instructions.',
            },
            locale,
          ),
        },
      },
      ['sheets', 'candidates'],
    ),
    tool(
      'evaluation_status',
      L(
        {
          ko: '평가 작업의 상태와 진행 수를 확인합니다.',
          en: 'Check evaluation status and progress.',
        },
        locale,
      ),
      { job_id },
    ),
    tool(
      'evaluation_cancel',
      L(
        {
          ko: '사용자가 취소를 요청할 때만 평가 작업을 취소하세요. 재개할 수 없습니다.',
          en: 'Permanently cancel this evaluation only when the user requests cancellation.',
        },
        locale,
      ),
      { job_id },
      ['job_id'],
    ),
    tool(
      'evaluation_resume',
      L(
        {
          ko: '일시정지한 작업을 재개합니다. 사용자가 지정한 새 총 호출 수와 시간(분) 한도만 전달하세요.',
          en: 'Resume a paused evaluation. Only pass new total call and minute limits specified by the user.',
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
