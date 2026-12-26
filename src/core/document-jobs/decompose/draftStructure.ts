import type { JsonObject } from '../../../provider/interop/protocol'
import * as modelText from '../documentContractText'

import { MD_DIALECT_V2 } from './dialectV2'
import { glyphObservations } from './glyphObservations'
import {
  headingObservationGuidance,
  observeUnavailableHeadings,
} from './headingObservations'
import { levelsAsRoles, levelsAsRolesGuidance } from './levelsAsRoles'
import { codePoints, markdownParagraphs, plainInline } from './markdownFacts'
import { withoutSampleMarks } from './sampleMarks'

/** Receipt observations never affect generation or trigger a retry. */
export function draftStructure(
  markdown: string,
  contract: JsonObject,
  prefixes?: Record<string, string>,
  own?: Record<string, string[]>,
): Partial<ReturnType<typeof observeDraftStructure>> {
  return contract.dialect === MD_DIALECT_V2
    ? observeDraftStructure(
        markdown,
        Object.keys(contract.roles ?? {}),
        prefixes,
        own,
      )
    : {}
}

function observeDraftStructure(
  markdown: string,
  roles: string[],
  prefixes?: Record<string, string>,
  own?: Record<string, string[]>,
) {
  const keys = roles.filter((k) => /^(H[1-6]|BODY)(:|$)/.test(k))
  const paragraphs = markdownParagraphs(markdown)
  const glyphs = withoutSampleMarks(
    glyphObservations(paragraphs, prefixes),
    own,
  )
  const lists = paragraphs.filter((p) => p.list)
  const unknown = paragraphs.flatMap((p) => {
    const role = p.role
    return role && !keys.includes(p.key)
      ? [
          {
            name: role.name,
            line: role.line,
            availableLevels: keys
              .filter((k) => k.endsWith(':' + role.name))
              .map((k) => k.split(':')[0]),
          },
        ]
      : []
  })
  const used = keys.filter((k) => paragraphs.some((p) => p.key === k))
  const headingKeysWithoutTemplate = observeUnavailableHeadings(
    paragraphs,
    keys,
  )
  const count = new Set([
    ...glyphs.filter((g) => g.kind !== 'unprefixed').map((g) => g.paragraph),
    ...lists,
  ]).size
  const levels = levelsAsRoles(paragraphs, keys)
  const guidance = [
    count || unknown.length > levels.length
      ? modelText.draftStructureGuidance(count)
      : '',
    levelsAsRolesGuidance(levels),
    headingObservationGuidance(headingKeysWithoutTemplate),
  ]
    .filter(Boolean)
    .join(' ')
  return {
    draft_structure: {
      leadingGlyphParagraphs: {
        count: glyphs.length,
        examples: glyphs.slice(0, 3).map(({ paragraph: p }) => ({
          line: p.line,
          text: codePoints(plainInline(p.text), 20),
        })),
      },
      markdownListItems: lists.length,
      unknownRoleDirectives: unknown,
      headingKeysWithoutTemplate,
      keysUsed: used,
      keysUnused: keys.filter((k) => !used.includes(k)),
    },
    ...(guidance ? { draft_structure_guidance: guidance } : {}),
  }
}
