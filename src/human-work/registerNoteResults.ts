import { type Menu, type TAbstractFile, TFile, TFolder } from 'obsidian'

import { NOTE_RESULT_VIEW_TYPE } from '../constants'
import { t } from '../i18n'
import type VerbexPlugin from '../main'

import { NotePickerModal } from './NotePickerModal'
import {
  type NoteResultJob,
  compareJob,
  folderPath,
  outlineJob,
  tasksJob,
} from './noteResultJobs'
import { NoteResultView } from './NoteResultView'
import { openNoteResult } from './openNoteResult'

const markdown = (file: TAbstractFile): file is TFile =>
  file instanceof TFile && file.extension.toLowerCase() === 'md'

export function registerNoteResults(plugin: VerbexPlugin) {
  const { app } = plugin
  const open = (job: NoteResultJob) => {
    void openNoteResult(plugin, job)
  }
  const choose = (a: TFile) =>
    new NotePickerModal(app, a.path, (b) => {
      if (app.vault.getFileByPath(a.path) === a && a.path !== b.path)
        open(compareJob(a.path, b.path))
    }).open()
  const add = (menu: Menu, title: string, icon: string, action: () => void) =>
    menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(action))

  plugin.registerView(NOTE_RESULT_VIEW_TYPE, (leaf) => new NoteResultView(leaf))
  plugin.registerEvent(
    app.workspace.on('file-menu', (menu, file) => {
      if (file instanceof TFolder) {
        add(menu, t('ui.noteResult.tasks'), 'list-checks', () =>
          open(tasksJob(folderPath(file))),
        )
      } else if (markdown(file)) {
        add(menu, t('ui.noteResult.outline'), 'list-tree', () =>
          open(outlineJob(file.path)),
        )
        add(menu, t('ui.noteResult.compareWith'), 'git-compare', () =>
          choose(file),
        )
      }
    }),
  )
  plugin.registerEvent(
    app.workspace.on('files-menu', (menu, files) => {
      if (files.length === 2 && files.every(markdown))
        add(menu, t('ui.noteResult.compare'), 'git-compare', () =>
          open(compareJob(files[0].path, files[1].path)),
        )
    }),
  )

  const command = (id: string, name: string, action: (file: TFile) => void) => {
    plugin.addCommand({
      id,
      name: name.replace(/^Verbex:[ ]*/, ''),
      checkCallback: (checking) => {
        const file = app.workspace.getActiveFile()
        if (file?.extension.toLowerCase() !== 'md') return false
        if (!checking) action(file)
        return true
      },
    })
  }
  command(
    'collect-current-folder-tasks',
    t('ui.noteResult.taskCommand'),
    (file) => open(tasksJob(folderPath(file.parent))),
  )
  command('outline-current-note', t('ui.noteResult.outlineCommand'), (file) =>
    open(outlineJob(file.path)),
  )
  command('compare-current-note', t('ui.noteResult.compareCommand'), choose)
}
