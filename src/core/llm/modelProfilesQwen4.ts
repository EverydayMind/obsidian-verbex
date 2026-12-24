import type { LocalizedText, ModelProfile } from './modelProfiles'

const L = (text: LocalizedText): LocalizedText => text

export const QWEN4_PROFILES: readonly ModelProfile[] = [
  {
    id: 'openrouter:qwen/qwen4-35b-a3b',
    providerType: 'openrouter',
    model: 'qwen/qwen4-35b-a3b',
    checkedAt: '2026-12-24',
    recommended: {
      temperature: { value: 0.3 },
      contextWindow: { value: 262_144 },
    },
    reasons: {
      temperature: L({
        ko: '기본값에서는 한국어 답 60개 중 34개에 한자나 영어 낱말이 섞였고, 0~0.4에서는 138개 중 34개였습니다. 지침을 더하는 방법은 듣지 않았습니다.',
        en: 'At the default, 34 of 60 Korean answers contained Chinese characters or stray English words; at 0 to 0.4 it was 34 of 138. Extra instructions did not help.',
      }),
      contextWindow: L({
        ko: '이 모델을 제공하는 공급자 가운데 가장 작은 문맥 창이 262,144 토큰입니다. 더 큰 공급자로 고정했다면 그 값을 쓰셔도 됩니다.',
        en: '262,144 tokens is the smallest context window among the providers of this model. If you pin a provider with a larger one, you can use that value.',
      }),
    },
    caveats: [
      {
        id: 'qwen4-many-steps',
        displayInCard: true,
        text: L({
          ko: '자료를 여러 번 다시 확인하는 편이라, 분석·차트·한글 저장을 한 번에 맡기면 자동 반복 한도(기본 16회)에 닿을 수 있습니다.',
          en: 'It tends to check the data several times, so a request that combines analysis, charts and a Hangul file can reach the automatic iteration limit (16 by default).',
        }),
      },
    ],
    evidence: {
      summary: L({
        ko: '차트·한글 보고서 여섯 시나리오에서 온도 0.3으로 5개 완료, 1개 반복 한도',
        en: 'Six chart and Hangul report scenarios at temperature 0.3: five completed, one reached the iteration limit.',
      }),
      docPaths: ['docs/plans/gemma4-trio-fixes-2026-12-24.md'],
    },
  },
]
