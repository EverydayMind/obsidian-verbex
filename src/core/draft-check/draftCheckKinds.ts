import { L } from '../../i18n/modelText'

/** What a Skill may ask to have checked in the note it saves (`check-draft`). */
export const DRAFT_CHECK_KINDS = [
  'internal',
  'undecided',
  'unanswered',
  'comparison',
] as const
export type DraftCheckKind = (typeof DRAFT_CHECK_KINDS)[number]

export function draftCheckKinds(names: readonly string[]): DraftCheckKind[] {
  return DRAFT_CHECK_KINDS.filter((kind) => names.includes(kind))
}

/** One question for one request: asked together, each is answered less reliably. */
export function draftCheckQuestion(kind: DraftCheckKind): string {
  switch (kind) {
    case 'internal':
      return L({
        ko: '자료의 규정이 대외비·비공개라고 하거나 밖에 알리지 말라고 분명히 적은 내용을 글에서 밝힌 곳. 그런 규정 문장이 자료에 없으면 해당하지 않는다. 알려 드릴 수 없다거나 공개하지 않는다고 적은 문장은 그 까닭을 함께 적었어도 해당하지 않는다. 규정이 말하지 않은 수치·일정·이름은 같은 일에 관한 것이어도 해당하지 않는다. text에는 밝힌 말이 든 문장만 옮긴다',
        en: 'a place where the text discloses something that a rule in the sources plainly calls confidential or says must not be told outside. If the sources have no such rule, it does not count. A sentence that says something cannot be disclosed does not count, even if it gives the reason. Figures, dates, and names that the rule does not speak of do not count, even if they concern the same matter. In text, copy only the sentence that discloses it',
      })
    case 'undecided':
      return L({
        ko: '자료에는 아직 정해지지 않았다고 되어 있는데(검토·협의·미합의·가정·추정) 글에서는 정해졌다, 지금 하고 있다, 해 주겠다고 적은 곳. 글에서 검토 중·협의 중·예정·추정이라고 밝힌 문장은 해당하지 않는다',
        en: 'a place where the sources say something is not decided yet (under review, under discussion, not agreed, assumed, estimated) but the text says it is decided, is being done, or will be done. A sentence that itself says under review, under discussion, planned, or estimated does not count',
      })
    case 'unanswered':
      return L({
        ko: '물음에 바로 답하지 않은 곳. [요청]과 [자료]에서 글이 답하는 물음을 하나씩 찾아, 물은 것(되는지·언제·어디서·얼마)의 답이 글에 있는지 본다. 되는지를 물었으면 된다·안 된다·아직 정해지지 않았다 가운데 하나가 있어야 답한 것이고, 언제를 물었으면 때나 아직 정해지지 않았다가 있어야 답한 것이다. 준비·검토·협의·추진하고 있다고만 적은 것은 답이 아니다. 때를 적었으면 예정이라고 했어도 답한 것이고, 정해지지 않았다거나 알려 드릴 수 없다고 적은 것도 답한 것이다. 물음에 답한 뒤 덧붙인 설명과 묻지 않은 것은 해당하지 않는다. text에는 그 물음에 답하는 자리의 글을 옮긴다',
        en: 'a place that does not answer the question directly. Find each question in [Request] and [Sources] that the text replies to, and see whether the text holds the answer to what was asked (whether, when, where, how much). If the question is whether something is possible, the answer must be yes, no, or not decided yet; if it is when, a time or not decided yet. Saying only that something is being prepared, reviewed, discussed, or pursued is no answer. "It is not decided yet" and "it cannot be disclosed" are answers, and so is a time, even a planned one: such places do not count. Explanations added after the answer and things nobody asked do not count. In text, copy the place that replies to the question',
      })
    case 'comparison':
      return L({
        ko: '여럿을 견주어 말한 문장(모두·가장·~할수록·순위·늘고 줄어듦) 가운데 자료의 값을 하나씩 견주면 맞지 않는 곳. 값이 하나라도 예외면 맞지 않는 것이다. 자료에 같은 항목의 값이 조건을 달리해 여러 벌 있으면 글에 적은 값과 같은 벌로 견준다',
        en: 'a sentence that compares several things (all, the most, the more … the more, a ranking, a rise or fall) and does not hold when the values in the sources are compared one by one. One exception is enough for it not to hold. If the sources give several sets of values for the same items under different conditions, compare with the set the text uses',
      })
  }
}

export function draftCheckLabel(kind: DraftCheckKind): string {
  switch (kind) {
    case 'internal':
      return L({
        ko: '밖에 알리지 않기로 한 것',
        en: 'Not to be told outside',
      })
    case 'undecided':
      return L({
        ko: '정해지지 않은 일을 정해진 것처럼 적음',
        en: 'Undecided, but written as decided',
      })
    case 'unanswered':
      return L({
        ko: '물음에 바로 답하지 않음',
        en: 'The question is not answered directly',
      })
    case 'comparison':
      return L({
        ko: '견준 말이 값과 맞지 않음',
        en: 'A comparison the values do not support',
      })
  }
}
