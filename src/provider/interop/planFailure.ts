import { L } from '../../i18n/modelText'

const messages = {
  document_changed: () =>
    L({
      ko: '문서의 revision 또는 epoch이 계획 생성 시점과 다르다.',
      en: 'The document revision or epoch differs from when the plan was created.',
    }),
  plan_unknown: () =>
    L({
      ko: '현재 요청의 계획 저장소에 이 plan_id의 적용 가능한 기록이 없다.',
      en: 'The plan store for this request has no applicable record for this plan_id.',
    }),
  plan_expired: () =>
    L({
      ko: '호스트의 계획 승인 기록이 만료됐다(처음 수집 뒤 5분).',
      en: 'The host plan approval record expired five minutes after initial collection.',
    }),
  pages_missing: () =>
    L({
      ko: '계획의 일부 쪽이 수집되지 않았다. 남은 쪽은 mode resolve에 이 plan_id와 cursor를 함께 주어 읽는다.',
      en: 'Some plan pages have not been collected. The remaining pages are read by mode resolve with this plan_id and cursor together.',
    }),
  observation_stale: () =>
    L({
      ko: '해당 계획 쪽의 관측 토큰이 현재 문맥에 없다.',
      en: 'No observation token for this plan page is in the current context.',
    }),
  plan_malformed: () =>
    L({
      ko: '계획 쪽을 조립할 수 없거나 연산이 20개를 넘거나 ID가 중복된다.',
      en: 'The plan pages cannot be assembled, there are more than 20 operations, or IDs are duplicated.',
    }),
  cancelled: () =>
    L({
      ko: '계획 승인 요청이 취소됐다.',
      en: 'The plan approval request was cancelled.',
    }),
  approval_binding_changed: () =>
    L({
      ko: '승인 후 계획 키, ID 또는 세대가 달라졌다.',
      en: 'The plan key, ID or generation changed after approval.',
    }),
}
export function planFailure(
  reason: keyof typeof messages,
  facts: Record<string, unknown> = {},
) {
  return messages[reason]() + '\n' + JSON.stringify({ reason, ...facts })
}
