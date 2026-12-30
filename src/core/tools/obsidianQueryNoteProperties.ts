import type { CachedMetadata } from 'obsidian'

import { parseFallback } from '../vault-facts/noteQueryFrontmatterFallback'

import { frontmatterDateText } from './obsidianQueryNoteDate'

/** A longer value than any date must not cost a row its place on the page. */
const MAX_DATE_CHARS = 60

/** The `date` property. A note that Obsidian has not indexed yet still has it in its text. */
export function noteDateText(
  cache: CachedMetadata | null,
  content: string,
): string {
  const { frontmatter } = cache ?? parseFallback(content)
  const text = frontmatterDateText(frontmatter?.date)
  return text.length > MAX_DATE_CHARS
    ? `${text.slice(0, MAX_DATE_CHARS - 1)}…`
    : text
}
