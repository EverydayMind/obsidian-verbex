export type Grade = { label: string; percent: number }
export const suggestedGrades: readonly Grade[] = ['A', 'B', 'C', 'D', 'E'].map(
  (label, i) => ({ label, percent: 100 - i * 10 }),
)

// Decimal strings represent exact inputs. Keep intermediate products in integer units.
type Decimal = number | string
function decimal(value: Decimal) {
  const text = String(value)
  if (!/^\d+(?:\.\d+)?$/.test(text))
    throw new RangeError('Expected nonnegative decimal')
  const [whole, fraction = ''] = text.split('.')
  return {
    n: BigInt(whole + fraction),
    scale: BigInt('1' + '0'.repeat(fraction.length)),
  }
}
function scale(places: number) {
  if (!Number.isInteger(places) || places < 0 || places > 15)
    throw new RangeError('Invalid precision')
  return BigInt('1' + '0'.repeat(places))
}
function units(value: Decimal, factor: bigint) {
  const d = decimal(value)
  if ((d.n * factor) % d.scale) throw new RangeError('Excess precision')
  return (d.n * factor) / d.scale
}
function numberOf(n: bigint, factor: bigint) {
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Unsafe score')
  const result = Number(n) / Number(factor)
  if (units(result, factor) !== n) throw new RangeError('Unsafe score')
  return result
}
export function gradeScore(max: Decimal, percent: Decimal, places: number) {
  const a = decimal(max),
    b = decimal(percent),
    factor = scale(places)
  if (b.n > BigInt(100) * b.scale) throw new RangeError('Invalid percentage')
  const denominator = a.scale * b.scale * BigInt(100)
  return numberOf(
    (a.n * b.n * factor + denominator / BigInt(2)) / denominator,
    factor,
  )
}
export function humanScore(input: Decimal, max: Decimal, places: number) {
  const factor = scale(places),
    n = units(input, factor),
    limit = decimal(max)
  if (n * limit.scale > limit.n * factor) throw new RangeError('Above maximum')
  return numberOf(n, factor)
}
export function totalScore(scores: readonly Decimal[], places: number) {
  const factor = scale(places)
  return numberOf(
    scores.reduce<bigint>((sum, item) => sum + units(item, factor), BigInt(0)),
    factor,
  )
}
