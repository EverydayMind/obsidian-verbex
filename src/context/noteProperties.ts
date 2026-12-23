/** Short single-value properties of a note, for a line above its excerpt. */
export function frontmatterProperties(text: string): [string, string][] {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (lines[0] !== '---') return []
  const end = lines.indexOf('---', 1)
  if (end < 0) return []
  const result: [string, string][] = []
  for (const line of lines.slice(1, end)) {
    if (/^\s/.test(line)) continue
    const match = /^([\p{L}\p{N} _-]{1,30}):\s*(.*?)\s*$/u.exec(line)
    if (!match) continue
    const key = match[1].trim()
    let value = match[2]
    if (/^(tags?|aliases|alias|cssclasses|cssclass|position)$/i.test(key))
      continue
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1)
    if (
      !value ||
      value.length > 40 ||
      /^[[{|>&*!#]/.test(value) ||
      value.includes('[[') ||
      value.includes('`')
    )
      continue
    result.push([key, value])
    if (result.length === 5) break
  }
  return result
}
