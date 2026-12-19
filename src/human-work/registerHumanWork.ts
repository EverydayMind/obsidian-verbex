import { type Menu, type TAbstractFile, TFolder } from 'obsidian'

import { FOLDER_CHECK_VIEW_TYPE } from '../constants'
import { t } from '../i18n'
import type VerbexPlugin from '../main'

import { FolderCheckView } from './FolderCheckView'
import { openFolderCheck } from './openFolderCheck'
import { registerNoteResults } from './registerNoteResults'

export function addFolderCheckMenuItem(
  menu: Menu,
  file: TAbstractFile,
  open: (path: string) => void,
): void {
  if (!(file instanceof TFolder)) return
  menu.addItem((item) =>
    item
      .setTitle(t('ui.folderCheck.menu'))
      .setIcon('folder-search')
      .onClick(() => open(file.path === '/' ? '' : file.path)),
  )
}

export function registerHumanWork(plugin: VerbexPlugin): void {
  plugin.registerView(
    FOLDER_CHECK_VIEW_TYPE,
    (leaf) => new FolderCheckView(leaf, plugin),
  )
  plugin.registerEvent(
    plugin.app.workspace.on('file-menu', (menu, file) =>
      addFolderCheckMenuItem(menu, file, (folder) => {
        void openFolderCheck(plugin, folder)
      }),
    ),
  )
  registerNoteResults(plugin)
  plugin.addCommand({
    id: 'check-current-folder',
    name: t('ui.folderCheck.command').replace(/^Verbex:[ ]*/, ''),
    checkCallback: (checking) => {
      const file = plugin.app.workspace.getActiveFile()
      if (!file || file.extension.toLowerCase() !== 'md') return false
      if (!checking)
        void openFolderCheck(
          plugin,
          file.parent?.path === '/' ? '' : (file.parent?.path ?? ''),
        )
      return true
    },
  })
}
