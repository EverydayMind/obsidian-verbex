export function median(
  values: number[],
): { value: number; position?: number; middle?: [number, number] } | undefined {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return { value: sorted[index], position: index + 1 }
  const a = sorted[index - 1]
  const b = sorted[index]
  const sum = a + b
  return {
    value: Number.isFinite(sum) ? sum / 2 : a / 2 + b / 2,
    middle: [a, b],
  }
}
