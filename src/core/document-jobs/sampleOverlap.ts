import { overlapTableDelimiters } from './overlapTableDelimiters'

const LIMIT = 200_000
const WINDOW = 20

type Example = { line: number; text: string }

function withoutFrontmatter(text: string): string {
  return text.replace(
    /^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/,
    (match) => match.replace(/[^\r\n]/g, ''),
  )
}

function normalize(text: string): string {
  return text
    .normalize('NFC')
    .replace(/<!--[ \t]*hwpx:[\s\S]*?-->/gi, '')
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|(?:[-+*]|\d+[.)])[ \t]+)/gm, '')
    .replace(/[*_]/g, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

export function sampleOverlap(
  sample: string,
  draft: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  if (Array.from(sample).length > LIMIT || Array.from(draft).length > LIMIT)
    return
  const sourceLines = withoutFrontmatter(sample).split(/\r?\n/)
  const boundaries = [
    ...overlapTableDelimiters(sourceLines),
    sourceLines.length,
  ]
  const windows = new Map<string, { source: string[]; position: number }[]>()
  let first = 0
  for (const end of boundaries) {
    signal?.throwIfAborted()
    const source = Array.from(
      normalize(sourceLines.slice(first, end).join('\n')),
    )
    first = end + 1
    for (let position = 0; position + WINDOW <= source.length; position++) {
      const key = source.slice(position, position + WINDOW).join('')
      const hit = { source, position }
      const positions = windows.get(key)
      if (positions) positions.push(hit)
      else windows.set(key, [hit])
    }
  }
  const lines = withoutFrontmatter(draft).split(/\r?\n/)
  for (const i of overlapTableDelimiters(lines)) lines[i] = ''
  const examples: Example[] = []
  let count = 0
  for (let i = 0; i < lines.length; ) {
    signal?.throwIfAborted()
    if (!lines[i].trim()) {
      i++
      continue
    }
    const line = i + 1
    const block: string[] = []
    while (i < lines.length && lines[i].trim()) block.push(lines[i++])
    const chars = Array.from(normalize(block.join('\n')))
    for (let j = 0; j + WINDOW <= chars.length; j++) {
      const positions = windows.get(chars.slice(j, j + WINDOW).join(''))
      if (!positions) continue
      count++
      if (examples.length < 3) {
        let length = WINDOW
        for (const { source, position } of positions) {
          let n = WINDOW
          while (
            n < 30 &&
            j + n < chars.length &&
            position + n < source.length &&
            chars[j + n] === source[position + n]
          )
            n++
          length = Math.max(length, n)
          if (length === 30) break
        }
        examples.push({ line, text: chars.slice(j, j + length).join('') })
      }
      break
    }
  }
  return { count, examples }
}
