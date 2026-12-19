import type { App } from 'obsidian'

import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import { overlapTableDelimiters } from '../document-jobs/overlapTableDelimiters'
import { splitFrontmatter } from '../tidy/noteBlocks'

import {
  NOTE_RESULT_MAX_BYTES,
  type NoteCalculationOptions,
  type ResultLocation,
  noteResultCheckpoint,
  previousNonblankLines,
} from './noteResultCalculation'
import {
  PREAMBLE_CHAPTER_PATTERN,
  sectionsByPattern,
  splitLines,
} from './noteSlicing'

const lawPrefix = '^[\\s>#*_-]*[【\\[]?\\s*'
export const articlePatterns = {
  law:
    lawPrefix +
    '(?:제\\s*\\d+\\s*(?:편|장|절|관|조)(?:\\s*의\\s*\\d+)?|第\\s*\\d+\\s*[編章節款條]|부\\s*칙)(?![가-힣\\d])',
  articles:
    lawPrefix +
    '(?:제\\s*\\d+\\s*조(?:\\s*의\\s*\\d+)?|第\\s*\\d+\\s*條|부\\s*칙)(?![가-힣\\d])',
  english:
    '^[\\s>#*_-]*(?:Article\\s+\\d[\\d.]*|§\\s*\\d[\\d.]*|' +
    PREAMBLE_CHAPTER_PATTERN.slice(4, -5) +
    ')(?![\\w.])',
  number: '^\\s*\\d+\\.(?!\\d)',
  letter: '^\\s*[가-힣]\\.',
}

type Preset = keyof typeof articlePatterns
export type OutlineKind = 'auto' | Preset
const koreanTypes = {
  편: 'part',
  編: 'part',
  장: 'chapter',
  章: 'chapter',
  절: 'section',
  節: 'section',
  관: 'subsection',
  款: 'subsection',
  조: 'article',
  條: 'article',
} as const
export type ArticleType =
  | (typeof koreanTypes)[keyof typeof koreanTypes]
  | 'addendum'
  | 'preamble'
  | 'number'
  | 'letter'
const levels: Record<ArticleType, number> = {
  part: 0,
  chapter: 1,
  addendum: 1,
  preamble: 1,
  section: 2,
  subsection: 3,
  article: 4,
  number: 4,
  letter: 4,
}
export type OutlineRow = {
  location: ResultLocation
  end: number
  title: string
  type?: ArticleType
  indent: number
}

function lineType(title: string, preset: Preset): ArticleType {
  if (preset === 'number' || preset === 'letter') return preset
  if (preset === 'english') {
    if (/^[\s>#*_-]*chapter/i.test(title)) return 'chapter'
    if (/^[\s>#*_-]*preamble/i.test(title)) return 'preamble'
    return 'article'
  }
  const match =
    /^[\s>#*_-]*[【[]?\s*(?:제|第)\s*\d+\s*([편장절관조編章節款條])/.exec(title)
  return match ? koreanTypes[match[1] as keyof typeof koreanTypes] : 'addendum'
}

export function outlineLines(content: string, lines: string[]): string[] {
  const clean = content.replace(/^\uFEFF/, '')
  const bodyStart = splitFrontmatter(clean).bodyStart
  let offset = 0
  let fence: string | undefined
  const visible = lines.map((raw, index) => {
    const line = index === 0 ? raw.replace(/^\uFEFF/, '') : raw
    const inFrontmatter = offset < bodyStart
    offset += line.length + (clean[offset + line.length] === '\r' ? 2 : 1)
    if (inFrontmatter) return ''
    const marker = /^\s*(?:>\s*)*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (
        marker?.[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !marker[2].trim()
      )
        fence = undefined
      return ''
    }
    if (!marker) return line
    fence = marker[1]
    return ''
  })
  for (const delimiter of overlapTableDelimiters(visible)) {
    visible[delimiter - 1] = ''
    visible[delimiter] = ''
    for (let row = delimiter + 1; visible[row]?.includes('|'); row++)
      visible[row] = ''
  }
  return visible
}

export function buildArticleOutline(
  path: string,
  content: string,
  kind: OutlineKind,
) {
  const lines = splitLines(content)
  const visible = outlineLines(content, lines)
  const presets: Preset[] = kind === 'auto' ? ['law', 'english'] : [kind]
  for (const preset of presets) {
    const { sections } = sectionsByPattern(visible, articlePatterns[preset])
    if (!sections.length) continue
    const previous = previousNonblankLines(lines)
    const counts = new Map<ArticleType, number>()
    const stack: { row: OutlineRow; level: number }[] = []
    const rows = sections.map((section): OutlineRow => {
      const index = section.startLine - 1
      const location = {
        path,
        line: section.startLine,
        raw: lines[index],
        previous: previous[index],
      }
      if (section.preamble)
        return { location, end: section.endLine, title: '', indent: 0 }
      const type = lineType(section.title, preset)
      const level = levels[type]
      counts.set(type, (counts.get(type) ?? 0) + 1)
      let last = stack.at(-1)
      while (last && last.level >= level) {
        last.row.end = index
        stack.pop()
        last = stack.at(-1)
      }
      const row = {
        location,
        type,
        end: lines.length,
        title: section.title,
        indent: 0,
      }
      stack.push({ row, level })
      return row
    })
    const presentLevels = [
      ...new Set([...counts.keys()].map((type) => levels[type])),
    ].sort((a, b) => a - b)
    for (const row of rows)
      if (row.type) row.indent = presentLevels.indexOf(levels[row.type])
    return { preset, rows, counts, lines: lines.length }
  }
  return {
    preset: undefined,
    rows: [],
    counts: new Map<ArticleType, number>(),
    lines: lines.length,
  }
}

export async function articleOutline(
  app: App,
  path: string,
  kind: OutlineKind,
  options: NoteCalculationOptions = {},
) {
  const file = app.vault.getFileByPath(path)
  if (file?.extension.toLowerCase() !== 'md')
    return { status: 'unavailable' as const }
  if (file.stat.size > NOTE_RESULT_MAX_BYTES)
    return { status: 'tooLarge' as const }
  const checkpoint = noteResultCheckpoint(options)
  options.signal?.throwIfAborted()
  const content = await app.vault.cachedRead(file)
  await checkpoint()
  options.onProgress?.(1, 1)
  options.signal?.throwIfAborted()
  if (new TextEncoder().encode(content).length > NOTE_RESULT_MAX_BYTES)
    return { status: 'tooLarge' as const }
  const result = buildArticleOutline(path, content, kind)
  await checkpoint()
  return {
    status: 'ok' as const,
    ...result,
    privateCount: Number(isAiPrivatePath(path)),
  }
}

export type ArticleOutlineResult = Awaited<ReturnType<typeof articleOutline>>
