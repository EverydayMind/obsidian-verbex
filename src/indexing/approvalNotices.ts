import { Notice } from 'obsidian'

export type NoticeButton = [label: string, act: () => void]

/** Notices that stay until answered; pressing any button takes one away. */
export class ApprovalNotices {
  private shown = new Set<Notice>()

  show(
    text: string,
    buttons: NoticeButton[],
    onLine?: (element: HTMLElement) => void,
  ): Notice {
    const fragment = createFragment((element) => {
      const line = element.createEl('p', { text })
      onLine?.(line)
      const row = element.createDiv({ cls: 'verbex-index-approval-actions' })
      for (const [label, act] of buttons)
        row.createEl('button', { text: label }).onclick = () => {
          this.hide(notice)
          act()
        }
    })
    const notice = new Notice(fragment, 0)
    this.shown.add(notice)
    return notice
  }

  hide(notice: Notice | null): void {
    if (!notice) return
    this.shown.delete(notice)
    notice.hide()
  }

  dispose(): void {
    for (const notice of this.shown) notice.hide()
    this.shown.clear()
  }
}
