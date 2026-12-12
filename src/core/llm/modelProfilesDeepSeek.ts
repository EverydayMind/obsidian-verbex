import type { LocalizedText, ModelProfile } from './modelProfiles'

const L = (text: LocalizedText): LocalizedText => text

export const DEEPSEEK_PROFILES: readonly ModelProfile[] = [
  {
    id: 'openrouter:deepseek/deepseek-v4.1-flash',
    providerType: 'openrouter',
    model: 'deepseek/deepseek-v4.1-flash',
    recommended: {
      maxOutputTokens: { value: 32_000 },
      contextWindow: { value: 1_048_576 },
    },
    reasons: {
      maxOutputTokens: L({
        ko: '긴 정리나 집계에서는 추론이 길어져 답을 쓰기 전에 기본 한도 8,000을 다 쓸 수 있습니다. 시험에서 실패하던 긴 집계가 32,000에서는 끝났습니다.',
        en: 'In long summaries or counts, reasoning can use up the default limit of 8,000 before the answer starts. A long count that failed in testing finished with 32,000.',
      }),
      contextWindow: L({
        ko: '모델의 실제 문맥 창(1,048,576 토큰)입니다. 비워 두면 32,000으로 보아 최대 출력 토큰이 8,000까지만 적용됩니다.',
        en: "The model's real context window (1,048,576 tokens). Left blank, Verbex assumes 32,000 and caps the output at 8,000.",
      }),
    },
    caveats: [],
    evidence: {
      summary: L({
        ko: '5차 재시험(2026-12-12): 짧은 질문 9/9, 긴 할 일 집계는 예약 8,000에서 실패하고 32,000에서 450건 정확',
        en: 'Fifth retest (2026-12-12): 9/9 short questions; a long task count failed with 8,000 reserved tokens and got all 450 right with 32,000.',
      }),
      docPaths: ['docs/plans/novice-retest-high-findings-2026-12-12.md'],
    },
    checkedAt: '2026-12-12',
  },
]
