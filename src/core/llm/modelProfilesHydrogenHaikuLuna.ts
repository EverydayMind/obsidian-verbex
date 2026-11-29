// 설정 화면 표시 전용 데이터, 근거 docs/plans/model-profiles-hydrogen-haiku-luna-2026-11-28.md
import type { LocalizedText, ModelProfile } from './modelProfiles'

// Same identity helper as modelProfiles.ts: the i18n source-purity check exempts ko text inside L(...).
const L = (text: LocalizedText): LocalizedText => text

export const HYDROGEN_HAIKU_LUNA_PROFILES: readonly ModelProfile[] = [
  {
    id: 'openrouter:google/gemini-4-hydrogen',
    providerType: 'openrouter',
    model: 'google/gemini-4-hydrogen',
    recommended: {
      toolTurnReasoningEffort: { value: 'low' },
      selectionReasoningEffort: { value: 'low' },
      contextWindow: { value: 1_048_576 },
    },
    reasons: {
      toolTurnReasoningEffort: L({
        ko: '기본 추론은 확인 호출이 길어져 반복 한도·출력 상한에 걸렸습니다. low에서 어려운 시나리오 8개 통과 21/24 → 23/24, 회당 95초 → 44초, 비용 약 ⅓입니다.',
        en: 'Default reasoning drew out verification calls into the loop limit and output cap. With low: 21/24 → 23/24 on eight hard scenarios, 95s → 44s per run, about one third of the cost.',
      }),
      selectionReasoningEffort: L({
        ko: '이 모델은 추론을 끌 수 없어 선택 호출도 none이 아니라 low로 둡니다.',
        en: 'This model cannot turn reasoning off, so the selection call uses low rather than none.',
      }),
      contextWindow: L({
        ko: '모델의 실제 문맥 창(1,048,576 토큰)에 맞춰 불필요한 분할 요약을 줄입니다.',
        en: 'Matches the model context window (1,048,576 tokens) to avoid unnecessary map-reduce splitting.',
      }),
    },
    caveats: [
      {
        id: 'hydrogen-reasoning-mandatory',
        text: L({
          ko: "gemini-4-hydrogen은 추론을 끌 수 없습니다. 추론을 끄는 값이 요청에 실리면 OpenRouter가 400(Reasoning is mandatory)으로 거절합니다: 도구 턴·선택 호출 추론 노력 none, 그리고 추론 노력을 따로 정하지 않은 호출에 실리는 '추론 사용 끄기'.",
          en: 'gemini-4-hydrogen cannot turn reasoning off. OpenRouter rejects any request that carries a disabling value with 400 (Reasoning is mandatory): tool-turn or selection reasoning effort none, and Reasoning enabled: Disable on calls that have no reasoning effort of their own.',
        }),
      },
      {
        id: 'hydrogen-cost',
        displayInCard: true,
        text: L({
          ko: '토큰 단가가 높아(입력 $1.5·출력 $7.5/백만) low에서도 회당 비용이 Gemma 4 31B의 약 6배입니다.',
          en: 'Token prices are high ($1.5 input / $7.5 output per million); even with low, a run costs about 6x Gemma 4 31B.',
        }),
      },
    ],
    evidence: {
      summary: L({
        ko: '어려운 시나리오 8개(Gemma4·nano가 약했던 것): 기본 21/24 → low 23/24, 95초 → 44초. 추론 끄기는 400',
        en: 'Eight hard scenarios (picked where Gemma4 and nano were weak): default 21/24 -> low 23/24; 95s -> 44s. Disabling reasoning returns 400.',
      }),
      docPaths: [
        'docs/plans/model-profiles-hydrogen-haiku-luna-2026-11-28.md',
        'docs/plans/model-evaluation-gemini-4-hydrogen-2026-11-28.md',
      ],
    },
    checkedAt: '2026-11-28',
  },
  {
    id: 'openrouter:anthropic/claude-haiku-5.5',
    providerType: 'openrouter',
    model: 'anthropic/claude-haiku-5.5',
    recommended: {
      toolTurnReasoningEffort: { value: 'low' },
      selectionReasoningEffort: { value: 'low' },
      contextWindow: { value: 1_000_000 },
    },
    reasons: {
      toolTurnReasoningEffort: L({
        ko: '기본 추론은 긴 노트·집계 답에서 출력 상한(8,000토큰)을 다 써 응답이 잘렸습니다(5/24). low에서 잘림 0, 통과 16/24 → 19/24입니다.',
        en: 'Default reasoning used up the 8,000-token output cap on long notes and aggregate answers (5/24 truncated). With low: no truncation, 16/24 → 19/24.',
      }),
      selectionReasoningEffort: L({
        ko: '선택 호출도 같은 수준으로 맞춥니다.',
        en: 'Keeps the selection call at the same level.',
      }),
      contextWindow: L({
        ko: '모델의 실제 문맥 창(1,000,000 토큰)에 맞춰 불필요한 분할 요약을 줄입니다.',
        en: 'Matches the model context window (1,000,000 tokens) to avoid unnecessary map-reduce splitting.',
      }),
    },
    caveats: [
      {
        id: 'haiku-output-truncation',
        text: L({
          ko: 'claude-haiku-5.5는 도구 턴 추론 노력을 정하지 않은 상태(모델 기본)에서 긴 노트를 쓰거나 많은 항목을 모을 때 추론이 출력 상한을 다 써 응답이 잘리는 것이 확인됐습니다(24회 중 5회). 도구 턴 추론 노력 low에서는 잘리지 않았습니다. 추론 객체의 노력 low는 재전송에서 추론 길이가 들쭉날쭉했습니다.',
          en: 'On claude-haiku-5.5, leaving tool-turn reasoning effort unset (model default) is confirmed to truncate responses when writing long notes or collecting many items, because reasoning uses up the output cap (5 of 24 runs). Tool-turn reasoning effort low did not truncate. Reasoning effort low in the reasoning object gave uneven reasoning lengths in replays.',
        }),
      },
    ],
    evidence: {
      summary: L({
        ko: '어려운 시나리오 8개: 기본 16/24(출력 잘림 5) → low 19/24(잘림 0)',
        en: 'Eight hard scenarios: default 16/24 (5 truncated) -> low 19/24 (none truncated).',
      }),
      docPaths: [
        'docs/plans/model-profiles-hydrogen-haiku-luna-2026-11-28.md',
        'docs/plans/model-evaluation-gemini-4-hydrogen-2026-11-28.md',
      ],
    },
    checkedAt: '2026-11-28',
  },
  {
    id: 'openrouter:openai/gpt-6-luna',
    providerType: 'openrouter',
    model: 'openai/gpt-6-luna',
    recommended: {
      toolTurnReasoningEffort: { unset: true },
      contextWindow: { value: 1_050_000 },
    },
    reasons: {
      toolTurnReasoningEffort: L({
        ko: '모델 기본 추론(짧음)이 가장 정확했습니다. low로 낮추면 긴 목록을 옮겨 쓸 때 항목을 빠뜨렸습니다(19/24 → 16/24).',
        en: "The model's default (short) reasoning was most accurate; low dropped items when copying long lists (19/24 -> 16/24).",
      }),
      contextWindow: L({
        ko: '모델의 실제 문맥 창(1,050,000 토큰)에 맞춰 불필요한 분할 요약을 줄입니다.',
        en: 'Matches the model context window (1,050,000 tokens) to avoid unnecessary map-reduce splitting.',
      }),
    },
    caveats: [
      {
        id: 'luna-low-omits',
        text: L({
          ko: 'gpt-6-luna는 도구 턴 추론 노력을 low로 낮추면 많은 항목을 노트로 옮길 때 일부를 빠뜨리는 것이 확인됐습니다. 추론을 더 줄이거나 끄는 다른 설정(none, 추론 객체의 노력 low·minimal, 추론 사용 끄기)은 시험하지 않았습니다. 추론을 줄이지 않고 모델 기본을 쓰기를 권장합니다.',
          en: 'On gpt-6-luna, lowering tool-turn reasoning effort to low is confirmed to drop items when copying many entries into a note. Other settings that reduce or disable reasoning (none, reasoning-object effort low or minimal, Reasoning enabled: Disable) were not tested. Keep the model default rather than reducing reasoning.',
        }),
      },
    ],
    evidence: {
      summary: L({
        ko: '어려운 시나리오 8개: 기본 19/24(회당 $0.005), low 16/24',
        en: 'Eight hard scenarios: default 19/24 ($0.005 per run); low 16/24.',
      }),
      docPaths: [
        'docs/plans/model-profiles-hydrogen-haiku-luna-2026-11-28.md',
        'docs/plans/model-evaluation-gemini-4-hydrogen-2026-11-28.md',
      ],
    },
    checkedAt: '2026-11-28',
  },
]
