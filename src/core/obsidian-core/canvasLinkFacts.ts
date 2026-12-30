import type { App } from 'obsidian'

import { type CanvasObject, isCanvasObject } from './canvasCommon'
import { stripCode } from './canvasLinkText'
import { exactVaultFile } from './exactVaultFile'

export type CanvasLinkFacts = {
  fileNodes: number
  /** Nodes whose file is missing; two nodes can name one file. */
  missingFileNodes: number
  /** The names of the missing files, each once. */
  missingFiles: string[]
  /** Different links; the same one in two places counts once. */
  links: number
  missingLinks: string[]
  /** False when `app.metadataCache?.getFirstLinkpathDest` is unavailable. */
  linksChecked: boolean
}

const WIKILINK_RE = /!?\[\[([^[\]\r\n]+)\]\]/g

function extractLinkpath(raw: string): string {
  const pipeIdx = raw.indexOf('|')
  const withoutAlias =
    pipeIdx >= 0 ? raw.slice(0, pipeIdx).replace(/\\$/, '') : raw
  const hashIdx = withoutAlias.indexOf('#')
  const withoutSubpath =
    hashIdx >= 0 ? withoutAlias.slice(0, hashIdx) : withoutAlias
  return withoutSubpath.trim()
}

export function inspectCanvasLinks(
  canvas: CanvasObject,
  canvasPath: string,
  app: App,
): CanvasLinkFacts {
  const nodes: CanvasObject[] = Array.isArray(canvas.nodes)
    ? canvas.nodes.filter(isCanvasObject)
    : []

  let fileNodes = 0
  let missingFileNodes = 0
  const missingFiles = new Set<string>()
  const distinctLinks = new Set<string>()

  for (const node of nodes) {
    if (node.type === 'file') {
      if (typeof node.file === 'string' && node.file.length > 0) {
        fileNodes += 1
        if (!exactVaultFile(app, node.file)) {
          missingFileNodes += 1
          missingFiles.add(node.file)
        }
      }
    } else if (node.type === 'text' && typeof node.text === 'string') {
      const visible = stripCode(node.text)
      for (const match of visible.matchAll(WIKILINK_RE)) {
        const linkpath = extractLinkpath(match[1])
        if (linkpath) distinctLinks.add(linkpath)
      }
    }
  }

  const linksChecked =
    typeof app.metadataCache?.getFirstLinkpathDest === 'function'
  const missingLinks: string[] = []
  if (linksChecked) {
    for (const linkpath of distinctLinks) {
      if (!app.metadataCache.getFirstLinkpathDest(linkpath, canvasPath)) {
        missingLinks.push(linkpath)
      }
    }
  }

  return {
    fileNodes,
    missingFileNodes,
    missingFiles: [...missingFiles],
    links: distinctLinks.size,
    missingLinks,
    linksChecked,
  }
}
