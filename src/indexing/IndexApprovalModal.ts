import { App, Modal, Setting } from 'obsidian'

import { runtimeTimers } from '../platform/runtime'

export type IndexApprovalRequest = {
  title: string
  intro: string
  /** Facts the decision needs, each with a short name. */
  rows: [name: string, text: string][]
  /** An extra permission; never on by default. */
  checkbox?: string
  /** The last one is the harmless answer and gets the focus. */
  buttons: { id: string; label: string; cta?: boolean }[]
}

export type IndexApprovalAnswer = { button: string; checked: boolean }

/** Explains an index run and returns the button pressed, if any. */
export class IndexApprovalModal extends Modal {
  private answer: IndexApprovalAnswer | null = null
  private checked = false

  private constructor(
    app: App,
    private readonly request: IndexApprovalRequest,
    private readonly resolve: (answer: IndexApprovalAnswer | null) => void,
  ) {
    super(app)
  }

  static ask(
    app: App,
    request: IndexApprovalRequest,
  ): Promise<IndexApprovalAnswer | null> {
    return new Promise((resolve) =>
      new IndexApprovalModal(app, request, resolve).open(),
    )
  }

  onOpen(): void {
    const { title, intro, rows, checkbox, buttons } = this.request
    this.modalEl.addClass('verbex-index-approval')
    this.titleEl.setText(title)
    this.contentEl.createEl('p', { text: intro })
    const list = this.contentEl.createEl('dl')
    for (const [name, text] of rows) {
      list.createEl('dt', { text: name })
      list.createEl('dd', { text })
    }
    if (checkbox)
      new Setting(this.contentEl).setName(checkbox).addToggle((toggle) =>
        toggle.setValue(false).onChange((value) => {
          this.checked = value
        }),
      )
    const row = this.contentEl.createDiv({ cls: 'modal-button-container' })
    let last: HTMLButtonElement | undefined
    for (const { id, label, cta } of buttons) {
      last = row.createEl('button', {
        text: label,
        cls: cta ? 'mod-cta' : undefined,
      })
      last.addEventListener('click', () => {
        this.answer = { button: id, checked: this.checked }
        this.close()
      })
    }
    // Enter pressed out of habit must not start the run. Obsidian focuses the
    // first button once the dialog is open, so this has to come after it.
    runtimeTimers.setTimeout(() => last?.focus(), 0)
  }

  onClose(): void {
    this.contentEl.empty()
    this.resolve(this.answer)
  }
}
