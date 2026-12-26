import type { Decimal } from './decimal'

export function median(
  values: Decimal[],
):
  | { value: Decimal; position?: number; middle?: [Decimal, Decimal] }
  | undefined {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a.cmp(b))
  const index = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return { value: sorted[index], position: index + 1 }
  const a = sorted[index - 1]
  const b = sorted[index]
  return { value: a.div(2).plus(b.div(2)), middle: [a, b] }
}
