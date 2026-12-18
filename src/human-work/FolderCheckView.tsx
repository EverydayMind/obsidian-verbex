import { ItemView, type WorkspaceLeaf } from 'obsidian'
import React from 'react'
import type { Root } from 'react-dom/client'

import { PaneErrorBoundary } from '../components/common/PaneErrorBoundary'
import { FOLDER_CHECK_VIEW_TYPE } from '../constants'
import {
  type FolderCheckResult,
  checkFolder,
} from '../core/vault-conventions/folderCheck'
import { t } from '../i18n'
import type VerbexPlugin from '../main'
import { createPluginRoot } from '../utils/react/pluginReactRoots'

import { FolderCheckPanel } from './FolderCheckPanel'

export class FolderCheckView extends ItemView {
  private root: Root | null = null
  private folder: string | undefined
  private recursive = true
  private result: FolderCheckResult | undefined
  private checking = false
  private controller: AbortController | null = null

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: VerbexPlugin,
  ) {
    super(leaf)
  }
  getViewType() {
    return FOLDER_CHECK_VIEW_TYPE
  }
  getDisplayText() {
    return t('ui.folderCheck.viewTitle')
  }
  getIcon() {
    return 'folder-search'
  }
  getState() {
    return { folder: this.folder, recursive: this.recursive }
  }
  async setState(
    state: { folder?: string; recursive?: boolean },
    _result: unknown,
  ): Promise<void> {
    this.folder = state.folder
    this.recursive = state.recursive ?? true
    // A view restored at startup waits for the layout, so the link cache is loaded.
    this.app.workspace.onLayoutReady(() => this.check())
  }
  onOpen(): Promise<void> {
    this.root = createPluginRoot(this.containerEl.children[1])
    this.renderPanel()
    return Promise.resolve()
  }
  async onClose(): Promise<void> {
    this.controller?.abort()
    this.root?.unmount()
    this.root = null
  }
  private check(): void {
    this.controller?.abort()
    this.result = undefined
    if (this.folder === undefined) {
      this.checking = false
      this.renderPanel()
      return
    }
    const controller = new AbortController()
    this.controller = controller
    const folder = this.folder
    const recursive = this.recursive
    this.checking = true
    this.renderPanel()
    window.setTimeout(() => {
      if (controller.signal.aborted) return
      const result = checkFolder(this.app, folder, {
        recursive,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      this.result = result
      this.checking = false
      this.renderPanel()
    }, 0)
  }
  private renderPanel(): void {
    this.root?.render(
      <React.StrictMode>
        <PaneErrorBoundary>
          <FolderCheckPanel
            app={this.app}
            plugin={this.plugin}
            folder={this.folder}
            recursive={this.recursive}
            result={this.result}
            checking={this.checking}
            onRecursive={(recursive) => {
              this.recursive = recursive
              this.check()
            }}
            onRecheck={() => this.check()}
          />
        </PaneErrorBoundary>
      </React.StrictMode>,
    )
  }
}
