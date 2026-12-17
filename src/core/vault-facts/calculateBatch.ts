import { L } from '../../i18n/modelText'

import { calculate } from './calculate'
import { expressionError } from './calculationArgumentText'

export function calculateBatch(expression: string): string {
  let depth = 0
  let start = 0
  const pieces: string[] = []
  for (let i = 0; i < expression.length; i++) {
    if (expression[i] === '(') depth++
    else if (expression[i] === ')') depth = Math.max(0, depth - 1)
    else if (expression[i] === ';' && depth === 0) {
      pieces.push(expression.slice(start, i).trim())
      start = i + 1
    }
  }
  if (!pieces.length) {
    if (expression.length > 500) throw new Error(expressionError())
    return calculate(expression)
  }
  pieces.push(expression.slice(start).trim())
  const expressions = pieces.filter(Boolean)
  if (
    expression.length > 2000 ||
    expressions.length > 20 ||
    expressions.some((part) => part.length > 500)
  )
    throw new Error(
      L({
        ko: '식이 너무 많거나 깁니다. ;로 나눈 식은 20개까지, 식마다 500자, 전체 2,000자까지입니다.',
        en: 'Too many or too long expressions. Separate at most 20 expressions with ;, each at most 500 characters and 2,000 in total.',
      }),
    )
  if (!expressions.length) throw new Error(expressionError())
  const skipped = pieces.length - expressions.length
  const suffix = skipped
    ? '\n' +
      L({
        ko: `빈 식 ${skipped}개를 건너뛰었습니다.`,
        en: `Skipped ${skipped} empty expression(s).`,
      })
    : ''
  if (expressions.length === 1) return calculate(expressions[0]) + suffix
  let successes = 0
  const lines =
    expressions
      .map((part, index) => {
        try {
          const result = calculate(part)
          successes++
          return `${index + 1}. ${result}`
        } catch (error) {
          return `${index + 1}. ${L({ ko: '오류', en: 'Error' })}: ${error instanceof Error ? error.message : String(error)}`
        }
      })
      .join('\n') + suffix
  if (!successes) throw new Error(lines)
  return lines
}
