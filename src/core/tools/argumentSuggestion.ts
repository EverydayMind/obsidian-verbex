function normalized(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

export function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++)
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    previous = current
  }
  return previous[b.length]
}

export function suggestion(key: string, valid: string[]): string | undefined {
  const value = normalized(key)
  if (!value) return undefined
  const prefixes = valid.filter((name) => {
    const candidate = normalized(name)
    return candidate.length >= 3 && value.startsWith(candidate)
  })
  if (prefixes.length === 1) return prefixes[0]
  if (prefixes.length > 1) return undefined
  const scored = valid
    .map((name) => {
      const candidate = normalized(name)
      const limit = candidate.length >= 6 ? 2 : 1
      return {
        name,
        score:
          Math.abs(candidate.length - value.length) <= limit &&
          value.length <= 64
            ? distance(value, candidate)
            : Infinity,
        limit,
      }
    })
    .filter(({ score, limit }) => score <= limit)
    .sort((a, b) => a.score - b.score)
  return scored.length && scored[0].score !== scored[1]?.score
    ? scored[0].name
    : undefined
}
