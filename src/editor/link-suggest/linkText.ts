import type { TFile } from 'obsidian'

import { checkAliasSafety } from './linkSpan'

export type LinkTextMode = 'typed' | 'title'

export type LinkReplacementResult =
  | { ok: true; linkText: string }
  | { ok: false; reason: 'forbidden_chars' }

export type MarkdownLinkGenerator = (
  file: TFile,
  sourcePath: string,
  subpath?: string,
  alias?: string,
) => string

function displaysVerbatim(generated: string, expectedDisplay: string): boolean {
  if (generated === `[[${expectedDisplay}]]`) return true
  if (
    generated.startsWith(`[${expectedDisplay}](`) &&
    generated.endsWith(')')
  ) {
    return true
  }
  return false
}

export function buildLinkReplacement(input: {
  file: TFile
  sourcePath: string
  spanText: string
  mode: LinkTextMode
  generateMarkdownLink: MarkdownLinkGenerator
}): LinkReplacementResult {
  if (input.mode === 'title') {
    return {
      ok: true,
      linkText: input.generateMarkdownLink(input.file, input.sourcePath),
    }
  }

  const safety = checkAliasSafety(input.spanText)
  if (!safety.safe) {
    return { ok: false, reason: safety.reason }
  }

  const plain = input.generateMarkdownLink(input.file, input.sourcePath)
  if (displaysVerbatim(plain, input.spanText)) {
    return { ok: true, linkText: plain }
  }

  return {
    ok: true,
    linkText: input.generateMarkdownLink(
      input.file,
      input.sourcePath,
      undefined,
      input.spanText,
    ),
  }
}
