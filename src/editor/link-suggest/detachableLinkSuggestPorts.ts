import type { TFile } from 'obsidian'

import type { VerbexSettings } from '../../settings/schema/setting.types'

import type {
  LinkSuggestEditorInfo,
  LinkSuggestExtensionPorts,
} from './linkSuggestExtension'

export type DetachableLinkSuggestPorts = {
  ports: LinkSuggestExtensionPorts
  detach: () => void
}

type Holder = {
  current: LinkSuggestExtensionPorts | null
  settings: VerbexSettings | null
}

/**
 * Wraps the extension ports so they can be cut loose on plugin unload.
 *
 * Editors that were open during a reload keep the extension they were created
 * with, so whatever the extension references stays alive. This module is kept
 * separate from registerLinkSuggestions on purpose: closures created there
 * share one V8 context that also holds the service, the title index and the
 * app. Every closure below captures only the small `holder` object.
 */
export function createDetachableLinkSuggestPorts(
  target: LinkSuggestExtensionPorts,
): DetachableLinkSuggestPorts {
  const holder: Holder = { current: target, settings: null }

  const service: LinkSuggestExtensionPorts['service'] = {
    search: (input) => {
      const live = holder.current
      return live ? live.service.search(input) : Promise.resolve(null)
    },
    dismissTarget: (sourcePath, targetPath) => {
      holder.current?.service.dismissTarget(sourcePath, targetPath)
    },
    retainSource: (sourcePath) => {
      holder.current?.service.retainSource(sourcePath)
    },
    releaseSource: (sourcePath) => {
      holder.current?.service.releaseSource(sourcePath)
    },
    isTargetStillEligible: (targetPath, sourcePath) => {
      const live = holder.current
      return live
        ? live.service.isTargetStillEligible(targetPath, sourcePath)
        : false
    },
  }
  if (target.service.cancelInFlight) {
    service.cancelInFlight = () => {
      holder.current?.service.cancelInFlight?.()
    }
  }

  const ports: LinkSuggestExtensionPorts = {
    isActive: () => {
      const live = holder.current
      return live ? live.isActive() : false
    },
    getSettings: () => {
      const live = holder.current
      if (live) return live.getSettings()
      if (holder.settings) return holder.settings
      throw new Error('link suggest ports were detached before settings')
    },
    service,
    getFileByPath: (path): TFile | null => {
      const live = holder.current
      return live ? live.getFileByPath(path) : null
    },
    generateMarkdownLink: (file, sourcePath, subpath, alias) => {
      const live = holder.current
      return live
        ? live.generateMarkdownLink(file, sourcePath, subpath, alias)
        : ''
    },
  }

  if (target.getEditorInfo) {
    ports.getEditorInfo = (state): LinkSuggestEditorInfo | null => {
      const live = holder.current
      return live?.getEditorInfo ? live.getEditorInfo(state) : null
    }
  }
  if (target.hasOtherSuggestion) {
    ports.hasOtherSuggestion = (doc) => {
      const live = holder.current
      return live?.hasOtherSuggestion ? live.hasOtherSuggestion(doc) : false
    }
  }

  const detach = (): void => {
    const live = holder.current
    if (!live) return
    holder.settings = live.getSettings()
    holder.current = null
  }

  return { ports, detach }
}
