import {
  type App,
  type FuzzyMatch,
  FuzzySuggestModal,
  type TFile,
} from 'obsidian'

import { t } from '../i18n'

import { resultNoteName } from './rowNavigation'

export class NotePickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    private readonly vaultApp: App,
    private readonly excluded: string,
    private readonly onPick: (file: TFile) => void,
  ) {
    super(vaultApp)
    this.setPlaceholder(t('ui.noteResult.pick'))
  }

  getItems(): TFile[] {
    return this.vaultApp.vault
      .getMarkdownFiles()
      .filter((file) => file.path !== this.excluded)
      .sort(
        (a, b) =>
          b.stat.mtime - a.stat.mtime || a.path.localeCompare(b.path, 'ko'),
      )
  }

  getItemText(file: TFile): string {
    return `${resultNoteName(this.vaultApp, file.path, file)} · ${file.parent?.path === '/' || !file.parent ? t('ui.noteResult.root') : file.parent.path}`
  }

  getSuggestions(query: string): FuzzyMatch<TFile>[] {
    if (!query.trim())
      return this.getItems().map((item) => ({
        item,
        match: { score: 0, matches: [] },
      }))
    return super
      .getSuggestions(query)
      .sort(
        (a, b) =>
          b.match.score - a.match.score ||
          b.item.stat.mtime - a.item.stat.mtime,
      )
  }

  onChooseItem(file: TFile): void {
    if (
      file.path !== this.excluded &&
      this.vaultApp.vault.getFileByPath(file.path) === file
    )
      this.onPick(file)
  }
}
