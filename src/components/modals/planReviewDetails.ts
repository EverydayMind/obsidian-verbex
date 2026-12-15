import { t } from '../../i18n'
import type { Review } from '../../provider/interop/planReview'

type Operation = Review['operations'][number]
type Block = NonNullable<Operation['before']>[number]

export function showPlanDetails(
  el: HTMLElement,
  o: Operation,
  showSize: (picture: NonNullable<Block['picture']>) => void,
) {
  if (o.status === 'unchanged')
    el.createEl('p', { text: t('ui.PlanReviewModal.unchanged') })
  else if (o.status !== 'resolved')
    el.createEl('p', {
      cls: 'mod-warning',
      text: [t('ui.PlanReviewModal.blocked'), o.status, o.reason].join(' '),
    })
  if (o.mapping) {
    el.createEl('strong', { text: t('ui.PlanReviewModal.mapping') })
    const list = el.createEl('ul')
    for (const { from, to, count } of o.mapping)
      list.createEl('li', {
        text: from + ' → ' + to + ' (' + String(count) + ')',
      })
  }
  if (o.like) {
    const { location, text, charShapes, candidateCount } = o.like
    el.createEl('p', {
      text: [t('ui.PlanReviewModal.sample'), location, text].join(' · '),
    })
    if (charShapes > 1)
      el.createEl('p', { text: t('ui.PlanReviewModal.representative') })
    if (candidateCount > 1)
      el.createEl('p', {
        text: t('ui.PlanReviewModal.candidates', { p0: candidateCount }),
      })
  }
  if (o.op === 'toc_pages') {
    el.createEl('p', { text: t('ui.PlanReviewModal.estimate') })
    if (o.toc) {
      const { entries, changed, unchanged, unpaired } = o.toc
      const missing = Math.max(unpaired.length, entries - changed - unchanged)
      if (missing > 0)
        el.createEl('p', {
          text: t('ui.PlanReviewModal.unpaired', { p0: missing }),
        })
      if (unpaired.length) {
        const list = el.createEl('ul')
        for (const u of unpaired)
          list.createEl('li', { text: u.entry + ' (' + u.reason + ')' })
      }
    }
  }
  function block(parent: HTMLElement, b: Block) {
    const title =
      b.kind === 'like_sample'
        ? t('ui.PlanReviewModal.sample')
        : b.kind === 'toc_entry'
          ? t('ui.PlanReviewModal.entry')
          : b.kind === 'toc_heading'
            ? t('ui.PlanReviewModal.heading')
            : t('ui.PlanReviewModal.before')
    parent.createEl('strong', { text: title + ' · ' + b.location })
    parent.createEl('pre', { text: b.text })
    if (b.picture) {
      parent.createEl('p', { text: b.picture.location })
      showSize(b.picture)
    }
  }
  const blocks = o.before ?? []
  let pairIndex = 0
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i],
      next = blocks[i + 1]
    if (
      o.op === 'toc_pages' &&
      b.kind === 'toc_entry' &&
      next?.kind === 'toc_heading'
    ) {
      const pair = el.createDiv({ cls: 'verbex-plan-pair' })
      block(pair.createDiv(), b)
      block(pair.createDiv(), next)
      const item = o.toc?.items[pairIndex++]
      if (item) {
        const match =
          item.match === 'exact'
            ? t('ui.PlanReviewModal.exact')
            : item.match === 'heading'
              ? t('ui.PlanReviewModal.explicit')
              : t('ui.PlanReviewModal.withoutNumbering')
        const source =
          item.source === 'position'
            ? t('ui.PlanReviewModal.position')
            : t('ui.PlanReviewModal.headerFooter')
        el.createEl('p', {
          text: [
            match,
            t('ui.PlanReviewModal.pages', { p0: item.shown, p1: item.page }),
            source,
          ].join(' · '),
        })
      }
      i++
    } else block(el, b)
  }
}
