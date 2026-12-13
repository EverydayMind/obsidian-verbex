const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const DELIMITER_CELL = /^:?-+:?$/

function cells(line: string): string[] {
  const parts = line.trim().split(/(?<!(?<!\\)(?:\\\\)*\\)\|/)
  if (parts.length > 1 && parts[0] === '') parts.shift()
  if (parts.length > 1 && parts.at(-1) === '') parts.pop()
  return parts.map((cell) => cell.trim())
}

export function overlapTableDelimiters(lines: string[]): Set<number> {
  const delimiters = new Set<number>()
  let fence = ''
  let header = ''
  for (const [i, line] of lines.entries()) {
    const marker = FENCE.exec(line)
    if (fence) {
      if (
        marker?.[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !marker[2].trim()
      )
        fence = ''
      continue
    }
    if (marker && !(marker[1].startsWith('`') && marker[2].includes('`'))) {
      fence = marker[1]
      header = ''
      continue
    }
    const row = cells(line)
    if (
      header.trim() &&
      !/^(?: {4}|\t| {0,3}(?:>|#{1,6}\s|[-+*]\s|\d+[.)]\s))/.test(header) &&
      !/^(?: {4}|\t)/.test(line) &&
      (header.includes('|') || line.includes('|')) &&
      row.every((cell) => DELIMITER_CELL.test(cell)) &&
      row.length === cells(header).length
    ) {
      delimiters.add(i)
      header = ''
    } else header = line
  }
  return delimiters
}
