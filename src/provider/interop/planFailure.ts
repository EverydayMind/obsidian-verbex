import { L } from '../../i18n/modelText'

const messages = {
  document_changed: () =>
    L({
      ko: '문서의 revision 또는 epoch이 계획 생성 시점과 다르다. 문서를 다시 관측하고 path와 mode:"resolve", operations로 새 계획을 만드세요.',
      en: 'The document revision or epoch differs from when the plan was created. Observe the document again and create a new plan with path, mode:"resolve", and operations.',
    }),
  plan_unknown: () =>
    L({
      ko: '현재 요청의 계획 저장소에 이 plan_id의 적용 가능한 기록이 없다. path, mode:"resolve", operations로 새 계획을 만드세요.',
      en: 'The plan store for this request has no applicable record for this plan_id. Create a new plan with path, mode:"resolve", and operations.',
    }),
  plan_expired: () =>
    L({
      ko: '호스트의 계획 승인 기록이 만료됐다(처음 수집 뒤 5분). path, mode:"resolve", operations로 새 계획을 만드세요.',
      en: 'The host plan approval record expired five minutes after initial collection. Create a new plan with path, mode:"resolve", and operations.',
    }),
  pages_missing: () =>
    L({
      ko: '계획의 일부 쪽이 수집되지 않았다. path, mode:"resolve", plan_id와 받은 cursor를 함께 주어 남은 쪽을 읽으세요. cursor가 없으면 처음부터 resolve하세요.',
      en: 'Some plan pages have not been collected. Read the remaining pages with path, mode:"resolve", plan_id, and the received cursor. If there is no cursor, resolve from the beginning.',
    }),
  observation_stale: () =>
    L({
      ko: '해당 계획 쪽의 관측 토큰이 현재 문맥에 없다. 문서를 다시 관측하고 path, mode:"resolve", operations로 새 계획을 만드세요.',
      en: 'No observation token for this plan page is in the current context. Observe the document again and create a new plan with path, mode:"resolve", and operations.',
    }),
  plan_malformed: () =>
    L({
      ko: '계획 쪽을 조립할 수 없거나 연산이 20개를 넘거나 ID가 중복된다. 연산을 고쳐 path, mode:"resolve", operations로 새 계획을 만드세요.',
      en: 'The plan pages cannot be assembled, there are more than 20 operations, or IDs are duplicated. Correct the operations and create a new plan with path, mode:"resolve", and operations.',
    }),
  cancelled: () =>
    L({
      ko: '계획 승인 요청이 취소됐다. 계속하려면 path, mode:"resolve", operations로 새 계획을 만드세요.',
      en: 'The plan approval request was cancelled. To continue, create a new plan with path, mode:"resolve", and operations.',
    }),
  approval_binding_changed: () =>
    L({
      ko: '승인 후 계획 키, ID 또는 세대가 달라졌다. path, mode:"resolve", operations로 새 계획을 만드세요.',
      en: 'The plan key, ID or generation changed after approval. Create a new plan with path, mode:"resolve", and operations.',
    }),
}
export function planFailure(
  reason: keyof typeof messages,
  facts: Record<string, unknown> = {},
) {
  return (
    L({
      ko: '변경은 적용되지 않았습니다. ',
      en: 'The change was not applied. ',
    }) +
    messages[reason]() +
    '\n' +
    JSON.stringify({ reason, ...facts })
  )
}
