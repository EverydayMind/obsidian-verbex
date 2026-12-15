const pattern =
  /['’]\d{2}\s*년|\d{4}\s*년\s*\d{1,2}\s*월(?:\s*\d{1,2}\s*일)?|\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?|\d{1,2}\s*월\s*[~∼〜]\s*\d{1,2}\s*월|[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*(?:만원|천원|억원|원|%|명|건|개월|개|일|년|월))?/gu
const powers: Record<string, number> = { 만원: 4, 천원: 3, 억원: 8, 원: 0 }

function normalize(raw: string) {
  if (/^['’]/.test(raw)) return
  if (/[~∼〜]/.test(raw) || /년.*월|^\d{4}\./.test(raw)) {
    const values = raw.match(/\d+/g)?.map(Number)
    return (
      (raw.includes('년') || raw.includes('.') ? 'date' : 'months') +
      JSON.stringify(values)
    )
  }
  const parts = /^([+-]?)([\d,]+)(?:\.(\d+))?\s*(\D+)$/.exec(raw)
  if (!parts) return
  const [, sign, integer, fraction = '', unit] = parts
  const scale = (powers[unit] ?? 0) - fraction.length
  const digits = integer.replaceAll(',', '') + fraction
  const padded = digits.padStart(1 - scale, '0')
  const pos = padded.length + Math.min(scale, 0)
  const whole = padded.slice(0, pos) + '0'.repeat(Math.max(0, scale))
  const decimal = padded.slice(pos).replace(/0+$/, '')
  return (
    (sign === '-' && /[1-9]/.test(digits) ? '-' : '') +
    whole.replace(/^0+(?=\d)/, '') +
    (decimal ? '.' + decimal : '') +
    (unit in powers ? '원' : unit)
  )
}

export function extractNumbers(text: string) {
  const counts = new Map<string, number>()
  return Array.from(text.matchAll(pattern), (m) => {
    const raw = m[0],
      occurrence = (counts.get(raw) ?? 0) + 1
    counts.set(raw, occurrence)
    return {
      raw,
      offset: m.index,
      occurrence,
      value: normalize(raw),
    }
  })
}

export function numberFacts(before: string, after: string) {
  const original = extractNumbers(before),
    proposed = extractNumbers(after)
  const remaining = new Set(proposed)
  function index(field: 'raw' | 'value') {
    const map = new Map<string, typeof proposed>()
    for (const item of [...remaining].reverse()) {
      const key = item[field]
      if (key === undefined) continue
      const bucket = map.get(key) ?? []
      bucket.push(item)
      map.set(key, bucket)
    }
    return (item: (typeof proposed)[number]) => {
      const key = item[field]
      const match = key === undefined ? undefined : map.get(key)?.pop()
      if (match) remaining.delete(match)
      return match
    }
  }
  const exact = index('raw')
  const unmatched = original.filter((n) => !exact(n))
  const equivalent = index('value')
  const same_value_different_text: {
    before: (typeof original)[number]
    after: (typeof proposed)[number]
  }[] = []
  const removed = unmatched.filter((n) => {
    const other = equivalent(n)
    if (other) same_value_different_text.push({ before: n, after: other })
    return !other
  })
  return {
    original,
    proposed,
    removed,
    added: [...remaining],
    same_value_different_text,
  }
}

export function differences(before: string, after: string) {
  const marker = (s: string) =>
    s.match(/^\s*(□|ㅇ|-|※|[•○●■]|\(?\d+[.)])/u)?.[1]
  const refs = (s: string): string[] =>
    s.match(/\[[^\]\n]+\]|\([^()\n]+\)/g) ?? []
  const left = refs(after)
  return {
    numbers: numberFacts(before, after),
    lengthRatio: Array.from(after).length / Array.from(before).length,
    leading: {
      before: marker(before),
      after: marker(after),
      changed: marker(before) !== marker(after),
    },
    missingReferences: refs(before).filter((ref) => {
      const i = left.indexOf(ref)
      if (i < 0) return true
      left.splice(i, 1)
      return false
    }),
  }
}
