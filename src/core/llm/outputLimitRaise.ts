import { t } from '../../i18n'
import { L } from '../../i18n/modelText'
import { MODEL_OUTPUT_TOKENS_MAX } from '../../types/chat-model.types'

import { MAX_OUTPUT_WINDOW_RATIO } from './contextWindow'

type UsedLimit = { contextWindow: number; outputBudget: number }

const RETRY_OUTPUT_TOKENS = 32_000
/** A smaller raise would only hit the new limit a little later. */
const MIN_RAISE_RATIO = 1.5

/** The first of `limits` worth asking for, within this window's share. */
function firstLarger(used: UsedLimit, limits: number[]): number | undefined {
  const share = Math.floor(used.contextWindow * MAX_OUTPUT_WINDOW_RATIO)
  return limits
    .map((limit) => Math.min(limit, share))
    .find((limit) => limit >= used.outputBudget * MIN_RAISE_RATIO)
}

/** The limit of the one automatic second request. */
export const raisedOutputBudget = (used: UsedLimit): number | undefined =>
  firstLarger(used, [RETRY_OUTPUT_TOKENS])

/** A limit worth setting for a model whose responses are cut off. */
export const suggestedOutputLimit = (used: UsedLimit): number | undefined =>
  firstLarger(used, [RETRY_OUTPUT_TOKENS, MODEL_OUTPUT_TOKENS_MAX])

/** Where to raise this model's limit, and to what: the end of a sentence. */
export function raiseLimitAdvice(raiseTo: number): string {
  const name = t('settings.chatModels.maxOutputTokensField.name')
  const list = t('settings.chatModels.title')
  const tab = t('settings.tabs.getStarted')
  const tokens = raiseTo.toLocaleString('en-US')
  return L({
    ko: `설정 › ${tab}의 ${list} 목록에서 이 모델의 "${name}"을 ${tokens} 토큰까지 올려 보세요.`,
    en: `raise "${name}" for this model to ${tokens} in the ${list} list under Settings › ${tab}.`,
  })
}
