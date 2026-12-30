export function validTaskDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

/** The due date as YYYY-MM-DD, 'invalid' when the mark holds no real date, undefined without a mark. */
export function taskDueDate(line: string): string | undefined {
  const signs = [...line.matchAll(/(?:📅|📆|🗓)\uFE0F?\s*([^\s\]),;]*)/gu)]
  const fields = [...line.matchAll(/[[(]\s*due\s*::\s*([^\])]*)[\])]/giu)]
  const sign = signs.at(-1)?.[1]
  // A bare mark holds no date, so a due field in the same line counts.
  const field = fields.at(-1)?.[1]?.trim()
  const value = sign === '' ? (field ?? sign) : (sign ?? field)
  return value === undefined
    ? undefined
    : validTaskDate(value)
      ? value
      : 'invalid'
}
