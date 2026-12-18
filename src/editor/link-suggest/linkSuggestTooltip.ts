import { t } from '../../i18n'

import type {
  LinkSuggestionSignal,
  RankedLinkSuggestion,
} from './linkSuggestionRanking'
import type { LinkSuggestFooterNotice } from './linkSuggestionService'

export type LinkSuggestTooltipModel = {
  items: readonly RankedLinkSuggestion[]
  selectedIndex: number
  footerNotice: LinkSuggestFooterNotice | null
  message: string | null
  /** Key hints for the footer, already built from the keys in effect. */
  footerHint: string
}

function signalLabel(signal: LinkSuggestionSignal): string {
  if (signal === 'title') return t('linkSuggestions.signals.title')
  if (signal === 'keyword') return t('linkSuggestions.signals.keyword')
  return t('linkSuggestions.signals.meaning')
}

function footerNoticeText(notice: LinkSuggestFooterNotice): string {
  if (notice.kind === 'semantic_preparing') {
    return t('linkSuggestions.notices.semanticPreparing')
  }
  if (notice.kind === 'remote_sent') {
    return t('linkSuggestions.notices.remoteSent', {
      provider: notice.provider,
    })
  }
  return t('linkSuggestions.notices.remoteBlockedPrivate', {
    provider: notice.provider,
  })
}

const TOOLTIP_MIN_WIDTH = 240
const TOOLTIP_FLOOR_WIDTH = 160

/**
 * Keeps the popup inside the editor pane. CodeMirror clamps tooltips to the
 * window, but Obsidian panes clip overflow. Idempotent: it recomputes from the
 * freshly written inline `left` on every call.
 */
export function fitTooltipIntoBounds(
  dom: HTMLElement,
  bounds: { left: number; right: number },
  margin = 8,
): void {
  const available = bounds.right - bounds.left - 2 * margin
  const maxWidth = Math.max(TOOLTIP_FLOOR_WIDTH, Math.min(420, available))
  dom.style.maxWidth = `${maxWidth}px`
  dom.style.minWidth = `${Math.min(TOOLTIP_MIN_WIDTH, maxWidth)}px`

  if (!dom.style.left) return
  const currentLeft = Number.parseFloat(dom.style.left)
  const rect = dom.getBoundingClientRect()
  const overflow = rect.right - (bounds.right - margin)
  if (overflow <= 0) return
  const minShiftedLeft = currentLeft - (rect.left - (bounds.left + margin))
  const shifted = Math.max(currentLeft - overflow, minShiftedLeft)
  if (shifted < currentLeft) dom.style.left = `${shifted}px`
}

export type RenderedTooltipHandle = {
  dom: HTMLElement
  update: (model: LinkSuggestTooltipModel) => void
}

/**
 * Pure DOM tooltip renderer for inline link suggestions. Uses only Obsidian's
 * DOM helpers (`createDiv`, `createSpan`, `createEl`, `setText`) and CSS classes.
 */
export function createLinkSuggestTooltipDom(
  ownerDoc: Document,
  initial: LinkSuggestTooltipModel,
  onSelectIndex: (index: number) => void,
): RenderedTooltipHandle {
  const root = ownerDoc.createElement('div')
  root.className = 'verbex-link-suggest-tooltip'

  const render = (model: LinkSuggestTooltipModel) => {
    root.empty()

    const active = model.items[model.selectedIndex] ?? model.items[0]
    if (active) {
      const header = root.createDiv({ cls: 'verbex-link-suggest-header' })
      header.setText(t('linkSuggestions.header', { text: active.span.text }))
    }

    if (model.message) {
      const msg = root.createDiv({ cls: 'verbex-link-suggest-message' })
      msg.setText(model.message)
    }

    if (model.items.length > 0) {
      const list = root.createDiv({
        cls: 'verbex-link-suggest-list',
        attr: {
          role: 'listbox',
          'aria-label': t('linkSuggestions.listboxLabel'),
        },
      })

      model.items.forEach((item, index) => {
        const selected = index === model.selectedIndex
        const row = list.createDiv({
          cls: selected
            ? ['verbex-link-suggest-item', 'is-selected']
            : 'verbex-link-suggest-item',
          attr: {
            role: 'option',
            'aria-selected': selected ? 'true' : 'false',
          },
        })

        const main = row.createDiv({ cls: 'verbex-link-suggest-main' })
        const titleEl = main.createSpan({ cls: 'verbex-link-suggest-title' })
        titleEl.setText(item.title)

        if (item.folder) {
          const folderEl = main.createSpan({
            cls: 'verbex-link-suggest-folder',
          })
          folderEl.setText(item.folder)
        }

        const signalsEl = row.createSpan({
          cls: 'verbex-link-suggest-signals',
        })
        for (const signal of item.signals) {
          const badge = signalsEl.createSpan({
            cls: 'verbex-link-suggest-signal',
          })
          badge.setText(signalLabel(signal))
        }

        row.addEventListener('mousedown', (event) => {
          event.preventDefault()
          event.stopPropagation()
          onSelectIndex(index)
        })
      })
    }

    if (model.footerNotice) {
      const notice = root.createDiv({ cls: 'verbex-link-suggest-notice' })
      notice.setText(footerNoticeText(model.footerNotice))
    }

    if (model.items.length > 0) {
      const footer = root.createDiv({ cls: 'verbex-link-suggest-footer' })
      footer.setText(model.footerHint)
    }
  }

  render(initial)

  return {
    dom: root,
    update: render,
  }
}
