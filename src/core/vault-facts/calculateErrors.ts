import { getModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'

import { statisticalRequirements } from './calculateFunctions'
import { requirements } from './calculationRequirements'

export function functionError(name: string): string {
  return (
    requirements(getModelLocale())[name] ??
    statisticalRequirements(getModelLocale())[name] ??
    L({
      ko: `알 수 없는 함수 ${name}. 사용 가능: sum, avg, min, max, median, stdev, stdevp, count, abs, sqrt, round, trunc, floor, ceil, pct_change, share.`,
      en: `Unknown function ${name}. Available: sum, avg, min, max, median, stdev, stdevp, count, abs, sqrt, round, trunc, floor, ceil, pct_change, share.`,
    })
  )
}
