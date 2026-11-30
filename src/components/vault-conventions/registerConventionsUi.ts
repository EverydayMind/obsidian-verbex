import { type Menu, type TAbstractFile, TFolder } from 'obsidian'

import { t } from '../../i18n'
import type VerbexPlugin from '../../main'

import { openVaultConventionsModal } from './ConventionsModal'

const commandName = (label: string): string => label.replace(/^Verbex:[ ]*/, '')

/** Adds the folder entry to a file-explorer menu; files get nothing. */
export function addConventionsFolderMenuItem(
  menu: Menu,
  file: TAbstractFile,
  open: (folderPath: string) => void,
): void {
  if (!(file instanceof TFolder)) return
  menu.addItem((item) =>
    item
      .setTitle(t('ui.vaultConventions.folderMenuRegister'))
      .setIcon('book-open')
      .onClick(() => open(file.path)),
  )
}

export function registerVaultConventionsUi(plugin: VerbexPlugin): void {
  plugin.addCommand({
    id: 'open-vault-conventions',
    name: commandName(t('ui.vaultConventions.openCommand')),
    callback: () => openVaultConventionsModal(plugin),
  })
  plugin.registerEvent(
    plugin.app.workspace.on('file-menu', (menu, file) =>
      addConventionsFolderMenuItem(menu, file, (path) =>
        openVaultConventionsModal(plugin, path),
      ),
    ),
  )
}
