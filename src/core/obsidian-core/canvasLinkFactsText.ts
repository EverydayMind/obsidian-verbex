import type { App } from 'obsidian'

import { L } from '../../i18n/modelText'

import { isCanvasObject } from './canvasCommon'
import { type CanvasLinkFacts, inspectCanvasLinks } from './canvasLinkFacts'

const MAX_MISSING_NAMES = 20

function formatMissingList(items: readonly string[]): string {
  const shown = items.slice(0, MAX_MISSING_NAMES).join(', ')
  const rest = items.length - MAX_MISSING_NAMES
  if (rest <= 0) return shown
  return L({
    ko: `${shown} 외 ${rest}개`,
    en: `${shown} and ${rest} more`,
  })
}

function formatCounts(fileNodes: number, links: number): string {
  const parts: string[] = []
  if (fileNodes > 0) {
    parts.push(
      L({
        ko: `파일 노드 ${fileNodes}개`,
        en: `${fileNodes} ${fileNodes === 1 ? 'file node' : 'file nodes'}`,
      }),
    )
  }
  if (links > 0) {
    parts.push(
      L({
        ko: `서로 다른 위키링크 ${links}개`,
        en: `${links} different ${links === 1 ? 'wikilink' : 'wikilinks'}`,
      }),
    )
  }
  return parts.join(L({ ko: '·', en: ', ' }))
}

export function formatCanvasLinkFacts(facts: CanvasLinkFacts): string | null {
  const checkedLinks = facts.linksChecked ? facts.links : 0
  const missingLinks = facts.linksChecked ? facts.missingLinks : []
  if (facts.fileNodes === 0 && checkedLinks === 0) return null

  const prefix = L({
    ko: '링크 확인(파일이 있는지만 확인, 제목·블록은 확인하지 않음): ',
    en: 'Link check (file existence only; headings and blocks not checked): ',
  })
  const counts = formatCounts(facts.fileNodes, checkedLinks)
  const uncheckedNote =
    !facts.linksChecked && facts.links > 0
      ? L({
          ko: ` · 위키링크 ${facts.links}개는 확인하지 못함`,
          en: `; ${facts.links} ${facts.links === 1 ? 'wikilink' : 'wikilinks'} not checked`,
        })
      : ''

  if (facts.missingFiles.length === 0 && missingLinks.length === 0) {
    return (
      prefix +
      L({
        ko: `${counts} 모두 있음`,
        en: `${counts} — all present`,
      }) +
      uncheckedNote
    )
  }

  const missingParts: string[] = []
  if (facts.missingFiles.length > 0) {
    const n = facts.missingFileNodes
    const list = formatMissingList(facts.missingFiles)
    missingParts.push(
      L({
        ko: `없는 파일 노드 ${n}개(${list})`,
        en: `${n} missing ${n === 1 ? 'file node' : 'file nodes'} (${list})`,
      }),
    )
  }
  if (missingLinks.length > 0) {
    const n = missingLinks.length
    const list = formatMissingList(missingLinks)
    missingParts.push(
      L({
        ko: `없는 위키링크 ${n}개(${list})`,
        en: `${n} missing ${n === 1 ? 'wikilink' : 'wikilinks'} (${list})`,
      }),
    )
  }
  const detail = missingParts.join(L({ ko: '·', en: '; ' }))
  return `${prefix}${counts} — ${detail}${uncheckedNote}`
}

export function canvasLinkFactsLineFromRaw(
  raw: string,
  canvasPath: string,
  app: App,
): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isCanvasObject(parsed)) return null
  return formatCanvasLinkFacts(inspectCanvasLinks(parsed, canvasPath, app))
}
