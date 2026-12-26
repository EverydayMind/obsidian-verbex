import { editDistance } from '../../../utils/editDistance'

import {
  type MarkdownParagraph,
  markdownParagraphs,
  plainInline,
} from './markdownFacts'

export type SamplePart = { title: string; under?: string }
/** A title of the sample and what the draft has in its place, a character or two off. */
export type TitleSlip = { title: string; written: string }
export type SampleParts = {
  total: number
  found: number
  missing: SamplePart[]
  slips: TitleSlip[]
}

const LIMIT = 200_000
const TITLE = 30
/** Fewer than this, or less of the sample than this, is another document and not the same report again. */
const FEWEST_FOUND = 3
const LEAST_FOUND = 0.7
const MOST_MISSING = 3

/** Numbering marks of Korean official documents, the outer ones first. */
const MARKS = [
  /^제\s?\d{1,2}\s?[장절조]\s*/,
  /^(?:[Ⅰ-Ⅻ][.)]?|[IVX]{1,4}[.)])\s*/,
  /^\d{1,2}\.(?!\d)\s*/,
  /^[가나다라마바사아자차카타파하]\.\s*/,
  /^\d{1,2}\)\s*/,
  /^[가나다라마바사아자차카타파하]\)\s*/,
  /^\(\d{1,2}\)\s*/,
  /^\([가나다라마바사아자차카타파하]\)\s*/,
  /^[①-⑳]\s*/,
]
/** A title has no full stop. What a line without one means is not looked at. */
const SENTENCE = /[.。]$/

type Block = {
  text: string
  key: string
  rank: number
  level: number
  title: boolean
  holds: boolean
}

const keyOf = (text: string) =>
  text.replace(/\([^()]*\)/g, '').replace(/[\d\s\p{P}\p{S}]/gu, '')

/** The paragraph as written; a list item gets back the number that its list took. */
function visible(paragraph: MarkdownParagraph, lines: string[]): string {
  const number = paragraph.list
    ? /^\s*(\d{1,2}[.)])\s/.exec(lines[paragraph.line - 1] ?? '')?.[1]
    : undefined
  return plainInline([number, paragraph.text].filter(Boolean).join(' ')).trim()
}

function blocksOf(markdown: string): Block[] {
  const lines = markdown.split(/\r?\n/)
  const paragraphs = markdownParagraphs(markdown)
  const blocks = paragraphs.map((paragraph) => {
    const text = visible(paragraph, lines)
    const rank = MARKS.findIndex((mark) => mark.test(text))
    const name = rank < 0 ? text : text.replace(MARKS[rank], '')
    return {
      text,
      key: keyOf(name),
      rank,
      level: Number(/^H([1-6])/.exec(paragraph.key)?.[1] ?? 7),
      title: [...name].length <= TITLE && !SENTENCE.test(name),
      holds: false,
    }
  })
  // A table, chart or picture under a line belongs to it as much as text does.
  const parted = (i: number) =>
    lines
      .slice(
        paragraphs[i].line,
        (paragraphs[i + 1]?.line ?? lines.length + 1) - 1,
      )
      .some((line) => line.trim() && !/^\s*<!--/.test(line))
  const alike = (i: number, k: number) =>
    blocks[i]?.rank === blocks[k]?.rank && blocks[i]?.level === blocks[k]?.level
  blocks.forEach((block, i) => {
    const under = parted(i)
    block.holds =
      block.rank < 0
        ? under || (i + 1 < blocks.length && blocks[i + 1].level > block.level)
        : (under || (i + 1 < blocks.length && !alike(i, i + 1))) &&
          !(i > 0 && alike(i, i - 1) && !parted(i - 1))
  })
  return blocks
}

/** Numbered titles, and headings of the levels whose blocks are titles. Items such as "1) …, 2) …" name no part. */
function partsOf(blocks: Block[]): Block[] {
  const levels = new Set(
    [2, 3, 4, 5, 6].filter((level) => {
      const own = blocks.filter((b) => b.level === level && b.rank < 0)
      return (
        own.length > 0 &&
        own.filter((b) => b.title && b.holds).length >= own.length * 0.6
      )
    }),
  )
  const seen = new Set<string>()
  return blocks.filter((block) => {
    const { key, title, holds, rank, level } = block
    if ([...key].length < 2 || !title || !holds || seen.has(key)) return false
    if (rank < 0 && !levels.has(level)) return false
    seen.add(key)
    return true
  })
}

/**
 * The parts of a sample that a new issue of the same report lacks. A draft that shares only some of the
 * sample's titles is another document in the same format, and nothing is said about it.
 */
export function missingSampleParts(
  sample: string,
  draft: string,
): SampleParts | undefined {
  if (sample.length > LIMIT || draft.length > LIMIT) return
  const parts = partsOf(blocksOf(sample))
  const written = blocksOf(draft)
  const has = ({ key }: Block) =>
    written.some(
      (block) =>
        block.key === key ||
        (block.title &&
          (block.rank >= 0 || block.holds) &&
          (block.key.includes(key) ||
            ([...block.key].length > 1 && key.includes(block.key)))),
    )
  const absent = parts.filter((part) => !has(part))
  if (!absent.length || absent.length > MOST_MISSING) return
  const keys = new Set(parts.map(({ key }) => key))
  const near = (block: Block, { key }: Block) => {
    const off = editDistance(block.key, key)
    return off <= 2 && off * 3 <= Math.max(block.key.length, key.length)
  }
  // A title as near to a second part of the sample may stand for either, or for neither.
  const strays = written.filter(
    (block) =>
      block.title &&
      (block.rank >= 0 || block.holds) &&
      !keys.has(block.key) &&
      absent.filter((part) => near(block, part)).length === 1,
  )
  const slipOf = (part: Block): TitleSlip[] =>
    strays
      .filter((block) => near(block, part))
      .slice(0, 1)
      .map((block) => ({ title: part.text, written: block.text }))
  const lacking = absent.filter((part) => !slipOf(part).length)
  const found = parts.length - lacking.length
  if (found < FEWEST_FOUND || found < parts.length * LEAST_FOUND) return
  return {
    total: parts.length,
    found,
    missing: lacking.map((part) => {
      const above = parts
        .slice(0, parts.indexOf(part))
        .reverse()
        .find((other) => other.rank >= 0 && other.rank < part.rank)
      return {
        title: part.text,
        ...(above ? { under: above.text } : {}),
      }
    }),
    slips: absent.flatMap(slipOf),
  }
}
