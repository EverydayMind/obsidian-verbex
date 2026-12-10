import type { LocalizedText, ModelProfile } from './modelProfiles'

const L = (text: LocalizedText): LocalizedText => text

export const SOLAR_MINI_PROFILES: readonly ModelProfile[] = [
  {
    id: 'openrouter:upstage/solar-mini-4-5',
    providerType: 'openrouter',
    model: 'upstage/solar-mini-4-5',
    recommended: {
      toolTurnReasoningEffort: { value: 'low' },
      contextWindow: { value: 524_288 },
    },
    reasons: {
      toolTurnReasoningEffort: L({
        ko: 'OpenRouter 기본값에서는 추론을 하지 않습니다(추론 토큰 0). low로 켜면 45개 시나리오 2회 62/90 → 75/90, 반복 한도로 끝난 회차 16 → 9입니다.',
        en: 'OpenRouter defaults to no reasoning (zero reasoning tokens). With low, two runs of 45 scenarios improved from 62/90 to 75/90, and loop-limit runs fell from 16 to 9.',
      }),
      contextWindow: L({
        ko: '실제 문맥 창은 524,288 토큰입니다.',
        en: 'The actual context window is 524,288 tokens.',
      }),
    },
    caveats: [
      {
        id: 'solar-mini-reasoning-off',
        text: L({
          ko: '도구를 쓰는 요청에서 추론이 꺼져 있습니다. 도구 턴 추론 노력 low를 권장합니다.',
          en: 'Reasoning is disabled for requests using tools. Low tool-turn reasoning effort is recommended.',
        }),
      },
      {
        id: 'solar-mini-known-weaknesses',
        displayInCard: true,
        text: L({
          ko: '차트 만들기와 긴 다단계 작업에서 확인을 되풀이하다 반복 한도에 걸리기 쉽습니다. 답에 덧붙인 개수·분포는 도구 결과와 대조하세요. 비용이 낮은 백업 후보입니다.',
          en: 'Chart creation and long multi-step tasks can repeat checks until the loop limit. Compare counts and distributions in answers with tool results. This is a low-cost backup candidate.',
        }),
      },
    ],
    evidence: {
      summary: L({
        ko: '45개×2: 기본 62/90 → low 75/90(Gemma 4 31B 39/45), 회당 약 $0.001',
        en: '45×2: default 62/90 → low 75/90 (Gemma 4 31B 39/45), about $0.001 per run.',
      }),
      docPaths: [
        'docs/plans/model-evaluation-solar-mini-4.5-2026-12-05.md',
        'docs/plans/solar-mini-followups-2026-12-05.md',
      ],
    },
    checkedAt: '2026-12-05',
  },
]
