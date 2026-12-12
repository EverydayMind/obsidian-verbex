import type { LocalizedText, ModelProfile } from './modelProfiles'

const L = (text: LocalizedText): LocalizedText => text

export const DEEPSEEK_PROFILES: readonly ModelProfile[] = [
  {
    id: 'openrouter:deepseek/deepseek-v4.1-flash',
    providerType: 'openrouter',
    model: 'deepseek/deepseek-v4.1-flash',
    recommended: {},
    reasons: {},
    caveats: [
      {
        id: 'deepseek-v4-1-flash-long-reasoning',
        displayInCard: true,
        text: L({
          ko: '긴 정리나 집계에서는 추론이 길어져 답을 쓰기 전에 출력 한도를 다 쓸 수 있습니다. 그때는 한도를 올려 한 번 더 요청하므로 시간이 더 걸립니다. 이런 일을 자주 맡기면 설정 › 고급의 "모델 출력용 예약 토큰"을 32,000으로 올리세요.',
          en: 'In long summaries or counts, reasoning can use up the output limit before the answer starts. Verbex then asks once more with a higher limit, which takes longer. If you often give it such work, raise "Reserved output tokens" under Settings › Advanced to 32,000.',
        }),
      },
    ],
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
