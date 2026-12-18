import type { Extension } from '@codemirror/state'
import type {
  App,
  Command,
  Editor,
  EventRef,
  MarkdownFileInfo,
  TFile,
} from 'obsidian'

import { dailyNoteExclusion } from '../../core/rag/dailyNoteFilter'
import {
  isGeneratedSidecar,
  shouldIndexSource,
} from '../../core/rag/documentSources/indexableSources'
import { t } from '../../i18n'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import { createDetachableLinkSuggestPorts } from './detachableLinkSuggestPorts'
import { createLinkSuggestExtension } from './linkSuggestExtension'
import {
  type LexicalSnapshotRanker,
  type LinkSuggestRagEngine,
  LinkSuggestionService,
} from './linkSuggestionService'
import {
  getEditorViewForEditor,
  triggerLinkSuggestCommandOnView,
} from './linkSuggestViewRegistry'
import { NoteTitleIndex } from './noteTitleIndex'

export type LinkSuggestionsPluginHost = {
  app: App
  registerEditorExtension: (extension: Extension) => void
  addCommand: (command: Command) => Command
  registerEvent: (eventRef: EventRef) => void
  register: (cb: () => unknown) => void
}

export type RegisterLinkSuggestionsPorts = {
  plugin: LinkSuggestionsPluginHost
  getSettings: () => VerbexSettings
  getLexicalIndex: () => LexicalSnapshotRanker | null | undefined
  getRAGEngineIfReady: () => LinkSuggestRagEngine | null
  getRAGEngineIfCreated: () => LinkSuggestRagEngine | null
  openRAGEngine: (reason: string) => Promise<LinkSuggestRagEngine>
  isActive: () => boolean
}

export function registerLinkSuggestions(
  ports: RegisterLinkSuggestionsPorts,
): void {
  const { plugin } = ports
  const { app } = plugin

  const titleIndex = new NoteTitleIndex({
    getMarkdownFiles: () => app.vault.getMarkdownFiles(),
    getFileCache: (file: TFile) => app.metadataCache.getFileCache(file),
  })

  plugin.registerEvent(
    app.metadataCache.on('changed', (file) => {
      titleIndex.onMetadataChanged(file)
    }),
  )
  plugin.registerEvent(
    app.vault.on('create', (file) => {
      titleIndex.onVaultCreate(file)
    }),
  )
  plugin.registerEvent(
    app.vault.on('delete', (file) => {
      titleIndex.onVaultDelete(file)
    }),
  )
  plugin.registerEvent(
    app.vault.on('rename', (file, oldPath) => {
      titleIndex.onVaultRename(file, oldPath)
    }),
  )

  const service = new LinkSuggestionService({
    getSettings: ports.getSettings,
    getLexicalIndex: ports.getLexicalIndex,
    getRAGEngineIfReady: ports.getRAGEngineIfReady,
    getRAGEngineIfCreated: ports.getRAGEngineIfCreated,
    openRAGEngine: ports.openRAGEngine,
    titleIndex,
    getFileByPath: (path) => app.vault.getFileByPath(path),
    cachedRead: (file) => app.vault.cachedRead(file),
    getFileCache: (file) => app.metadataCache.getFileCache(file),
    getFirstLinkpathDest: (linkpath, sourcePath) =>
      app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath),
    shouldIndexSource: (file, settings) =>
      shouldIndexSource(file, settings, false, app),
    isGeneratedSidecar: (file, settings) =>
      isGeneratedSidecar(app, file, settings),
    isDailyNoteExcluded: (path, settings) => {
      const matcher = dailyNoteExclusion(
        app,
        settings.verbex.relatedNotes.excludeDailyNotes,
      )
      return matcher ? matcher(path) : false
    },
  })

  // Open editors keep this extension after a plugin reload, so it only gets
  // ports that are detached on unload.
  const detachable = createDetachableLinkSuggestPorts({
    getSettings: ports.getSettings,
    isActive: ports.isActive,
    service,
    getFileByPath: (path) => app.vault.getFileByPath(path),
    generateMarkdownLink: (file, sourcePath, subpath, alias) =>
      app.fileManager.generateMarkdownLink(file, sourcePath, subpath, alias),
  })
  const extension = createLinkSuggestExtension(detachable.ports)

  plugin.registerEditorExtension(extension)

  plugin.addCommand({
    id: 'suggest-note-link',
    name: t('linkSuggestions.commandName'),
    editorCheckCallback: (
      checking: boolean,
      editor: Editor,
      ctx: MarkdownFileInfo,
    ) => {
      if (!ports.isActive()) return false
      const view = getEditorViewForEditor(editor)
      if (!view || ctx.file?.extension !== 'md') return false
      if (checking) return true
      triggerLinkSuggestCommandOnView(view)
      return true
    },
  })

  let cleaned = false
  plugin.register(() => {
    if (cleaned) return
    cleaned = true
    detachable.detach()
    service.dispose()
    titleIndex.dispose()
  })
}
