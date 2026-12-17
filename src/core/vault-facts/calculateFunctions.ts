import type { ModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'

export function statisticalFunction(
  name: string,
  values: number[],
): number | undefined {
  if (name === 'count' && values.length) return values.length
  if (name === 'median' && values.length) {
    const sorted = [...values].sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    return sorted.length % 2
      ? sorted[middle]
      : sorted[middle - 1] / 2 + sorted[middle] / 2
  }
  if (
    (name === 'stdev' && values.length >= 2) ||
    (name === 'stdevp' && values.length >= 1)
  ) {
    let mean = 0
    let variance = 0
    const denominator = name === 'stdev' ? values.length - 1 : values.length
    values.forEach((value, i) => {
      const delta = value - mean
      mean += delta / (i + 1)
      variance += (delta / denominator) * (value - mean)
    })
    return Math.sqrt(variance)
  }
  return undefined
}

export function statisticalRequirements(
  locale: ModelLocale,
): Record<string, string> {
  return {
    median: L(
      {
        ko: 'median(x, ...)은 인자가 1개 이상 필요합니다.',
        en: 'median(x, ...) requires at least one argument.',
      },
      locale,
    ),
    stdev: L(
      {
        ko: 'stdev(x, ...)는 인자가 2개 이상 필요합니다(표본 표준편차).',
        en: 'stdev(x, ...) requires at least two arguments (sample standard deviation).',
      },
      locale,
    ),
    stdevp: L(
      {
        ko: 'stdevp(x, ...)는 인자가 1개 이상 필요합니다(모표준편차).',
        en: 'stdevp(x, ...) requires at least one argument (population standard deviation).',
      },
      locale,
    ),
    count: L(
      {
        ko: 'count(x, ...)는 인자가 1개 이상 필요합니다.',
        en: 'count(x, ...) requires at least one argument.',
      },
      locale,
    ),
  }
}
