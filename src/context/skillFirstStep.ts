import { L } from '../i18n/modelText'
import type { VerbexContextTrace } from '../verbex/types'

import { hasAutomaticContext } from './contextScopeGuidance'

/** Longer text belongs in the Skill's body. */
const MAX_LENGTH = 300

/** Frontmatter `first-step`: one line, or nothing when the value is not one. */
export function skillFirstStep(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const line = value.replace(/\s+/g, ' ').trim()
  return line && line.length <= MAX_LENGTH ? line : undefined
}

/**
 * The first step of the chosen Skills, said again right before the request.
 * Gemma 4 answers from the collected excerpts and passes over the same step in
 * the system text (0/30, next to the request 20/20), so it is said only when the
 * request carries such excerpts.
 */
export function skillFirstSteps(
  context: VerbexContextTrace | null,
  skills: readonly { name?: string; firstStep?: string }[] | undefined,
): string {
  if (!context || !hasAutomaticContext(context)) return ''
  const lines = (skills ?? []).flatMap(({ name, firstStep }) =>
    firstStep
      ? [name ? `${name.replace(/\s+/g, ' ')}: ${firstStep}` : firstStep]
      : [],
  )
  if (!lines.length) return ''
  const heading = L({
    ko: '[이번 요청에 고른 Skill의 첫 단계]',
    en: '[First step of the Skill chosen for this request]',
  })
  return lines.map((line) => `${heading} ${line}`).join('\n')
}
