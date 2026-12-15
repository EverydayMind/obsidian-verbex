import { App, Modal } from 'obsidian'

import { t } from '../../i18n'
import type { Review } from '../../provider/interop/planReview'

import { showPlanDetails } from './planReviewDetails'
type Decision = 'allow' | 'reject'
export class PlanReviewModal extends Modal {
  private done = false
  private urls: string[] = []
  private showSize(p: {
    widthMm: number
    heightMm: number
    widthPx: number
    heightPx: number
    description?: string
  }) {
    this.contentEl.createEl('p', {
      text: [
        p.widthPx && p.heightPx
          ? [p.widthPx, p.heightPx].join(' × ') + ' px'
          : '— px',
        [Number(p.widthMm.toFixed(3)), Number(p.heightMm.toFixed(3))].join(
          ' × ',
        ) + ' mm',
        p.description,
      ]
        .filter(Boolean)
        .join(' · '),
    })
  }
  private abort = () => this.finish('reject')
  constructor(
    app: App,
    private path: string,
    private review: Review,
    private resolve: (decision: Decision) => void,
    private signal?: AbortSignal,
    private batch?: string,
  ) {
    super(app)
  }
  onOpen(): void {
    this.titleEl.setText(t('ui.PlanReviewModal.title'))
    const el = this.contentEl
    if (this.batch)
      el.createEl('strong', { text: t('ui.Rewrite.batch') + ' ' + this.batch })
    el.createEl('p', { text: this.path })
    el.createEl('p', { text: t('ui.PlanReviewModal.note') })
    for (const o of this.review.operations) {
      el.createEl('h4', { text: [o.id, o.op].join(' · ') })
      if (o.formatting)
        el.createEl('p', {
          text: t('ui.Rewrite.formatting') + ' · ' + o.formatting,
        })
      if (o.label) {
        const change = o.after?.changes?.[0]
        const value =
          o.op === 'form_set'
            ? t('ui.PlanReviewModal.value')
            : change
              ? [change.from, change.to].join(' → ')
              : ''
        el.createEl('p', {
          text:
            [o.label.location, o.label.text].join(' · ') +
            (value ? (o.op === 'form_set' ? ' → ' : ' · ') + value : ''),
        })
      }
      showPlanDetails(el, o, (p) => this.showSize(p))
      if (o.after?.picture) {
        const p = o.after.picture,
          local = this.review.pictures?.get(o.id)
        el.createEl('strong', { text: t('ui.PlanReviewModal.after') })
        el.createEl('pre', { text: p.path })
        el.createEl('p', { text: String(p.bytes) + ' bytes · ' + p.widthBasis })
        this.showSize(p)
        if (local?.error)
          el.createEl('p', { cls: 'mod-warning', text: local.error })
        if (local?.blob) {
          const src = URL.createObjectURL(local.blob)
          this.urls.push(src)
          el.createEl('img', {
            cls: 'verbex-plan-image',
            attr: { src, alt: p.description ?? p.path },
          })
        }
      }
      if (o.op === 'delete_paragraph')
        el.createEl('p', { text: t('ui.PlanReviewModal.remove') })
      else if (o.after?.texts) {
        el.createEl('strong', { text: t('ui.PlanReviewModal.after') })
        for (const text of o.after.texts) el.createEl('pre', { text })
      } else if (o.after?.lengths)
        el.createEl('p', {
          text:
            t('ui.PlanReviewModal.lengths') +
            ' · ' +
            o.after.lengths.join(', '),
        })
    }
    const buttons = el.createDiv({ cls: 'modal-button-container' })
    if (
      this.review.operations.every(
        (o) =>
          o.status === 'resolved' &&
          (!o.after?.picture || !!this.review.pictures?.get(o.id)?.blob),
      )
    )
      buttons
        .createEl('button', {
          cls: 'mod-cta',
          text: t('ui.PlanReviewModal.apply'),
        })
        .addEventListener('click', () => this.finish('allow'))
    buttons
      .createEl('button', { text: t('ui.PlanReviewModal.cancel') })
      .addEventListener('click', this.abort)
    if (this.signal?.aborted) this.abort()
    else this.signal?.addEventListener('abort', this.abort, { once: true })
  }
  private finish(decision: Decision) {
    if (this.done) return
    this.done = true
    this.resolve(decision)
    this.close()
  }
  onClose(): void {
    this.signal?.removeEventListener('abort', this.abort)
    if (!this.done) this.resolve('reject')
    this.done = true
    for (const url of this.urls) URL.revokeObjectURL(url)
    this.urls = []
    this.contentEl.empty()
  }
}
