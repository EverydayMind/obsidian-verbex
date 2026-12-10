import type { StateEffectType, StateField } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

import { runtimeTimers } from '../../platform/runtime'

import type { ShownAutoSuggestions } from './autoPopupGuards'
import type { LinkSuggestPopupState } from './linkSuggestExtension'
import type { RankedLinkSuggestion } from './linkSuggestionRanking'

export class CompositionHighlight {
  private timers = new Set<ReturnType<typeof runtimeTimers.setTimeout>>()
  private recorded = new WeakSet()

  constructor(
    private view: EditorView,
    private field: StateField<LinkSuggestPopupState | null>,
    private effect: StateEffectType<null>,
    private shown: ShownAutoSuggestions,
    private isActive: () => boolean,
  ) {}

  record(popup: LinkSuggestPopupState): void {
    this.recordItems(popup.tooltipKey, popup.items)
  }

  alreadyShown(items: readonly RankedLinkSuggestion[]): boolean {
    const visible = items.filter((item) => item.gatePassed)
    return (
      visible.length > 0 &&
      visible.every((item) =>
        this.shown.has(item.path, item.span.from, item.span.to),
      )
    )
  }

  recordItems(key: object, items: readonly RankedLinkSuggestion[]): void {
    this.shown.record(
      items
        .filter((item) => item.gatePassed)
        .map((item) => ({
          path: item.path,
          from: item.span.from,
          to: item.span.to,
        })),
    )
    this.recorded.add(key)
  }

  end(): void {
    const key = this.view.state.field(this.field, false)?.tooltipKey
    if (!key) return
    const timer = runtimeTimers.setTimeout(() => {
      this.timers.delete(timer)
      if (!this.isActive()) return
      const popup = this.view.state.field(this.field, false)
      if (
        !popup ||
        popup.tooltipKey !== key ||
        this.view.composing ||
        this.view.compositionStarted
      )
        return
      if (popup.suppressHighlight)
        this.view.dispatch({ effects: this.effect.of(null) })
      if (popup.mode === 'auto' && !this.recorded.has(key)) this.record(popup)
    }, 0)
    this.timers.add(timer)
  }

  destroy(): void {
    for (const timer of this.timers) runtimeTimers.clearTimeout(timer)
    this.timers.clear()
  }
}
