import type { ModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'

import { Decimal, add, toDigits, total } from './decimal'

/** The lowest and the highest n of the rounding functions: ten decimals to units of a trillion. */
const DIGITS = [-12, 10] as const

const ROUNDINGS: Record<string, Parameters<typeof toDigits>[2]> = {
  round: Decimal.ROUND_HALF_UP,
  trunc: Decimal.ROUND_DOWN,
  floor: Decimal.ROUND_FLOOR,
  ceil: Decimal.ROUND_CEIL,
}
export const ROUNDING_NAMES = Object.keys(ROUNDINGS)

export function roundingFunction(
  name: string,
  values: Decimal[],
): Decimal | undefined {
  if (!Object.hasOwn(ROUNDINGS, name) || !values.length || values.length > 2)
    return undefined
  const digits = values[1]?.toNumber() ?? 0
  return Number.isInteger(digits) && digits >= DIGITS[0] && digits <= DIGITS[1]
    ? toDigits(values[0], digits, ROUNDINGS[name])
    : undefined
}

export function statisticalFunction(
  name: string,
  values: Decimal[],
): Decimal | undefined {
  if (name === 'count' && values.length) return new Decimal(values.length)
  if (name === 'median' && values.length) {
    const sorted = [...values].sort((a, b) => a.cmp(b))
    const middle = Math.floor(sorted.length / 2)
    return sorted.length % 2
      ? sorted[middle]
      : sorted[middle - 1].div(2).plus(sorted[middle].div(2))
  }
  if (
    (name === 'stdev' && values.length >= 2) ||
    (name === 'stdevp' && values.length >= 1)
  ) {
    const mean = total(values).div(values.length).negated()
    const squares = values.map((value) => add(value, mean).pow(2))
    return total(squares)
      .div(name === 'stdev' ? values.length - 1 : values.length)
      .sqrt()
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
