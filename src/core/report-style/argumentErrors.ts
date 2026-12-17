import type { ErrorObject } from 'ajv'

import { L } from '../../i18n/modelText'

function parts(path: string): string[] {
  const result: string[] = []
  const tokens = /\.([^.[\]]+)|\[(\d+)\]|\['((?:\\.|[^'\\])*)'\]/g
  for (const match of path.matchAll(tokens)) {
    result.push(
      match[1] ??
        match[2] ??
        match[3].replace(
          /\\([\\'n rft])/g,
          (_all, c: string) => ({ n: '\n', r: '\r', f: '\f', t: '\t' })[c] ?? c,
        ),
    )
  }
  return result
}

function expected(keyword: string, p: Record<string, unknown>): string {
  const value = (v: unknown) => (JSON.stringify(v) ?? String(v)).slice(0, 64)
  const limit = value(p.limit)
  switch (keyword) {
    case 'required':
      return L({ ko: '필수 필드', en: 'required field' })
    case 'additionalProperties':
      return L({ ko: '허용된 필드', en: 'allowed field' })
    case 'type':
      return L({ ko: `${value(p.type)} 타입`, en: `type ${value(p.type)}` })
    case 'enum': {
      const values = Array.isArray(p.allowedValues)
        ? p.allowedValues.slice(0, 10).map(value).join(', ')
        : ''
      return L({ ko: `허용값 ${values}`, en: `one of ${values}` })
    }
    case 'const':
      return L({
        ko: `고정값 ${value(p.allowedValue)}`,
        en: `constant ${value(p.allowedValue)}`,
      })
    case 'minimum':
      return L({ ko: `${limit} 이상`, en: `at least ${limit}` })
    case 'maximum':
      return L({ ko: `${limit} 이하`, en: `at most ${limit}` })
    case 'exclusiveMinimum':
      return L({ ko: `${limit} 초과`, en: `greater than ${limit}` })
    case 'exclusiveMaximum':
      return L({ ko: `${limit} 미만`, en: `less than ${limit}` })
    case 'multipleOf':
      return L({
        ko: `${value(p.multipleOf)}의 배수`,
        en: `multiple of ${value(p.multipleOf)}`,
      })
    case 'minLength':
      return L({ ko: `최소 ${limit}자`, en: `at least ${limit} characters` })
    case 'maxLength':
      return L({ ko: `최대 ${limit}자`, en: `at most ${limit} characters` })
    case 'minItems':
      return L({ ko: `항목 최소 ${limit}개`, en: `at least ${limit} items` })
    case 'maxItems':
      return L({ ko: `항목 최대 ${limit}개`, en: `at most ${limit} items` })
    case 'maxProperties':
      return L({ ko: `필드 최대 ${limit}개`, en: `at most ${limit} fields` })
    case 'pattern':
      return L({
        ko: `패턴 ${value(p.pattern)} 일치`,
        en: `matching pattern ${value(p.pattern)}`,
      })
    case 'format':
      return L({
        ko: `형식 ${value(p.format)} 일치`,
        en: `matching format ${value(p.format)}`,
      })
    case 'uniqueItems':
      return L({
        ko: `항목 ${value(p.i)}와 ${value(p.j)}가 서로 달라야 함`,
        en: `items ${value(p.i)} and ${value(p.j)} must differ`,
      })
    case 'oneOf':
      return L({
        ko: '조건 중 정확히 하나 일치',
        en: 'exactly one alternative',
      })
    case 'anyOf':
      return L({ ko: '조건 중 하나 이상 일치', en: 'at least one alternative' })
    case 'not':
      return L({
        ko: '금지된 조건에 일치하지 않음',
        en: 'must not match the forbidden schema',
      })
    case 'if':
      return L({
        ko: `${value(p.failingKeyword)} 조건 일치`,
        en: `matching ${value(p.failingKeyword)} condition`,
      })
    case 'propertyNames':
      return L({
        ko: `필드 이름 ${value(p.propertyName)} 조건 일치`,
        en: `valid field name ${value(p.propertyName)}`,
      })
    case 'false schema':
      return L({ ko: '허용되지 않는 값', en: 'no value allowed' })
    default:
      return keyword.slice(0, 64)
  }
}

export function formatArgumentErrors(
  tool: string,
  input: unknown,
  errors: ErrorObject[],
): string {
  const lines = errors.map((error) => {
    const params = error.params as Record<string, unknown>
    const segments = parts(error.dataPath)
    if (error.keyword === 'required') {
      const missing =
        typeof params.missingProperty === 'string' ? params.missingProperty : ''
      segments.push(
        ...(missing.startsWith('.') || missing.startsWith('[')
          ? parts(missing)
          : [missing]),
      )
    } else if (error.keyword === 'additionalProperties')
      segments.push(
        typeof params.additionalProperty === 'string'
          ? params.additionalProperty
          : '',
      )
    let value: unknown = input
    for (const key of segments)
      value =
        value !== null && typeof value === 'object'
          ? (value as Record<string, unknown>)[key]
          : undefined
    const path = (
      '$' +
      segments
        .map((key) =>
          /^\d+$/.test(key)
            ? `[${key}]`
            : /^[a-z$_][a-z$_0-9]*$/i.test(key)
              ? `.${key.slice(0, 64)}`
              : `[${JSON.stringify(key.slice(0, 64))}]`,
        )
        .join('')
    ).slice(0, 256)
    const type =
      value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
    const condition = expected(error.keyword, params)
    // A missing field has no value, so it is not reported as received type "undefined".
    if (error.keyword === 'required')
      return L({
        ko: `${path}: ${condition}가 없습니다.`,
        en: `${path}: ${condition} is missing.`,
      })
    return L({
      ko: `${path}: 기대 조건 ${condition}, 받은 타입 ${type}.`,
      en: `${path}: expected ${condition}; received type ${type}.`,
    })
  })
  const prefix = L({
    ko: `${tool} 인자가 올바르지 않습니다.\n`,
    en: `Invalid ${tool} arguments.\n`,
  }).slice(0, 256)
  let result = prefix
  let shown = 0
  for (const line of lines) {
    const next = `${shown + 1}. ${line}\n`
    if (result.length + next.length > 1800) break
    result += next
    shown++
  }
  if (shown < lines.length)
    result += L({
      ko: `문제 ${lines.length}개 중 ${shown}개 표시.`,
      en: `Showing ${shown} of ${lines.length} problems.`,
    })
  return result
}
