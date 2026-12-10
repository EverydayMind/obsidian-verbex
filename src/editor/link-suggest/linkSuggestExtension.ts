import {
  type EditorSelection,
  type EditorState,
  type Extension,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
  showTooltip,
} from '@codemirror/view'
import { type Editor, type TFile, editorInfoField } from 'obsidian'

import { t } from '../../i18n'
import { runtimeTimers } from '../../platform/runtime'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import {
  ShownAutoSuggestions,
  caretStillAt,
  compositionChange,
  resolvePauseCursor,
  rewritesSameText,
} from './autoPopupGuards'
import { CompositionHighlight } from './compositionHighlight'
import type { RankedLinkSuggestion } from './linkSuggestionRanking'
import type {
  LinkSuggestFooterNotice,
  LinkSuggestSearchInput,
  LinkSuggestSearchOutput,
} from './linkSuggestionService'
import { createLinkSuggestKeymap } from './linkSuggestKeymap'
import {
  type RenderedTooltipHandle,
  createLinkSuggestTooltipDom,
  fitTooltipIntoBounds,
} from './linkSuggestTooltip'
import { type MarkdownLinkGenerator, buildLinkReplacement } from './linkText'
import {
  carryProseBlockCache,
  checkProseContext,
  checkSelectionProseContext,
} from './proseContext'
import { findTypedRun } from './typedRun'

const MAX_SELECTION_COMMAND_CHARS = 200

export type LinkSuggestPopupState = {
  mode: 'auto' | 'command'
  generation: number
  tooltipKey: object
  sourcePath: string
  doc: Text
  cursorPos: number
  items: readonly RankedLinkSuggestion[]
  /** Every target that passed the gate before the candidate limit was applied. */
  gatedPaths: readonly string[]
  selectedIndex: number
  footerNotice: LinkSuggestFooterNotice | null
  message: string | null
  suppressHighlight?: boolean
}

export type LinkSuggestEditorInfo = {
  file: TFile | null
  editor?: Editor
}

export type LinkSuggestExtensionService = {
  search: (
    input: LinkSuggestSearchInput,
  ) => Promise<LinkSuggestSearchOutput | null>
  cancelInFlight?: () => void
  dismissTarget: (sourcePath: string, targetPath: string) => void
  retainSource: (sourcePath: string) => void
  releaseSource: (sourcePath: string) => void
  isTargetStillEligible: (targetPath: string, sourcePath: string) => boolean
}

export type LinkSuggestExtensionPorts = {
  getSettings: () => VerbexSettings
  isActive: () => boolean
  service: LinkSuggestExtensionService
  getFileByPath: (path: string) => TFile | null
  generateMarkdownLink: MarkdownLinkGenerator
  getEditorInfo?: (state: EditorState) => LinkSuggestEditorInfo | null
  hasOtherSuggestion?: (doc: Document) => boolean
}

export type LinkSuggestViewController = {
  triggerCommand: () => void
  close: () => void
}

const openPopupEffect = StateEffect.define<LinkSuggestPopupState>()
const closePopupEffect = StateEffect.define()
const moveSelectionEffect = StateEffect.define<number>()
const setMessageEffect = StateEffect.define<string>()
const showHighlightEffect = StateEffect.define()

const editorToViewMap = new WeakMap<Editor, EditorView>()
const viewToControllerMap = new WeakMap<EditorView, LinkSuggestViewController>()

export function getEditorViewForEditor(editor: Editor): EditorView | undefined {
  return editorToViewMap.get(editor)
}

export function triggerLinkSuggestCommandOnView(view: EditorView): boolean {
  const controller = viewToControllerMap.get(view)
  if (!controller) return false
  controller.triggerCommand()
  return true
}

export function hasVisibleOtherSuggestion(doc: Document): boolean {
  const containers = doc.querySelectorAll('.suggestion-container')
  for (const container of Array.from(containers)) {
    if (container.getClientRects().length > 0) return true
  }
  return false
}

function defaultGetEditorInfo(
  state: EditorState,
): LinkSuggestEditorInfo | null {
  try {
    const info = state.field(editorInfoField, false)
    if (!info) return null
    return { file: info.file, editor: info.editor }
  } catch {
    return null
  }
}

export function createLinkSuggestExtension(
  ports: LinkSuggestExtensionPorts,
): Extension {
  const getInfo = ports.getEditorInfo ?? defaultGetEditorInfo
  const checkOtherSuggestion =
    ports.hasOtherSuggestion ?? hasVisibleOtherSuggestion

  const activeTooltipDomByView = new WeakMap<EditorView, HTMLElement>()
  const tooltipByKey = new WeakMap<object, Tooltip>()

  const linkSuggestField = StateField.define<LinkSuggestPopupState | null>({
    create: () => null,
    update: (value, tr) => {
      for (const effect of tr.effects) {
        if (effect.is(closePopupEffect)) return null
        if (effect.is(openPopupEffect)) return effect.value
      }
      if (!value || (tr.docChanged && !rewritesSameText(tr))) return null
      if (
        tr.selection &&
        (value.mode !== 'auto' ||
          !caretStillAt(
            tr.state.selection,
            tr.startState.selection,
            value.cursorPos,
          ))
      )
        return null
      let next = tr.docChanged ? { ...value, doc: tr.state.doc } : value
      for (const effect of tr.effects) {
        if (effect.is(moveSelectionEffect)) {
          next = { ...next, selectedIndex: effect.value }
        } else if (effect.is(setMessageEffect)) {
          next = { ...next, message: effect.value }
        } else if (effect.is(showHighlightEffect)) {
          next = { ...next, suppressHighlight: false }
        }
      }
      return next
    },
  })

  const applyCandidate = (
    view: EditorView,
    popup: LinkSuggestPopupState,
    index: number,
  ): 'applied' | 'composing' | 'other_popup' | 'aborted' | 'blocked_chars' => {
    if (view.composing || view.compositionStarted) {
      return 'composing'
    }

    const item = popup.items[index]
    if (!item) {
      view.dispatch({ effects: closePopupEffect.of(null) })
      return 'aborted'
    }

    if (checkOtherSuggestion(view.dom.ownerDocument)) {
      view.dispatch({ effects: closePopupEffect.of(null) })
      return 'other_popup'
    }

    const currentPopup = view.state.field(linkSuggestField, false)
    const info = getInfo(view.state)
    const currentFile = info?.file
    const span = item.span

    if (
      !ports.isActive() ||
      !currentPopup ||
      currentPopup.generation !== popup.generation ||
      !currentFile ||
      currentFile.path !== popup.sourcePath ||
      view.state.readOnly ||
      view.state.selection.ranges.length !== 1 ||
      view.state.doc !== popup.doc ||
      span.from < 0 ||
      span.to > view.state.doc.length ||
      span.from >= span.to ||
      view.state.doc.sliceString(span.from, span.to) !== span.text
    ) {
      view.dispatch({ effects: closePopupEffect.of(null) })
      return 'aborted'
    }

    const targetFile = ports.getFileByPath(item.path)
    if (
      !targetFile ||
      !ports.service.isTargetStillEligible(item.path, popup.sourcePath)
    ) {
      view.dispatch({ effects: closePopupEffect.of(null) })
      return 'aborted'
    }

    const linkResult = buildLinkReplacement({
      file: targetFile,
      sourcePath: popup.sourcePath,
      spanText: span.text,
      mode: ports.getSettings().verbex.linkSuggestions.linkText,
      generateMarkdownLink: ports.generateMarkdownLink,
    })

    if (!linkResult.ok) {
      view.dispatch({
        effects: setMessageEffect.of(
          t('linkSuggestions.errors.forbiddenChars'),
        ),
      })
      return 'blocked_chars'
    }

    const changes = view.state.changes({
      from: span.from,
      to: span.to,
      insert: linkResult.linkText,
    })
    const nextCursor = changes.mapPos(popup.cursorPos, 1)

    view.dispatch({
      changes,
      selection: { anchor: nextCursor },
      userEvent: 'input.complete',
      scrollIntoView: false,
      effects: closePopupEffect.of(null),
    })
    return 'applied'
  }

  const tooltipFacet = showTooltip.compute([linkSuggestField], (state) => {
    const popup = state.field(linkSuggestField, false)
    if (!popup) return null
    const cached = tooltipByKey.get(popup.tooltipKey)
    if (cached) return cached

    const selected = popup.items[popup.selectedIndex] ?? popup.items[0]
    const anchorPos = selected ? selected.span.from : popup.cursorPos
    const endPos = popup.cursorPos

    const tooltip: Tooltip = {
      pos: anchorPos,
      end: endPos,
      above: false,
      create: (view: EditorView) => {
        const current = view.state.field(linkSuggestField, false) ?? popup
        const handle: RenderedTooltipHandle = createLinkSuggestTooltipDom(
          view.dom.ownerDocument,
          {
            items: current.items,
            selectedIndex: current.selectedIndex,
            footerNotice: current.footerNotice,
            message: current.message,
          },
          (clickedIndex) => {
            if (view.composing || view.compositionStarted) return
            const latest = view.state.field(linkSuggestField, false)
            if (!latest) return
            applyCandidate(view, latest, clickedIndex)
          },
        )
        return {
          dom: handle.dom,
          positioned: () =>
            fitTooltipIntoBounds(handle.dom, view.dom.getBoundingClientRect()),
          mount: () => {
            activeTooltipDomByView.set(view, handle.dom)
          },
          update: (update: ViewUpdate) => {
            const next = update.state.field(linkSuggestField, false)
            if (!next) return
            handle.update({
              items: next.items,
              selectedIndex: next.selectedIndex,
              footerNotice: next.footerNotice,
              message: next.message,
            })
          },
          destroy: () => {
            if (activeTooltipDomByView.get(view) === handle.dom) {
              activeTooltipDomByView.delete(view)
            }
          },
        }
      },
    }
    tooltipByKey.set(popup.tooltipKey, tooltip)
    return tooltip
  })

  const highlightFacet = EditorView.decorations.compute(
    [linkSuggestField],
    (state): DecorationSet => {
      const popup = state.field(linkSuggestField, false)
      if (!popup || popup.suppressHighlight || popup.items.length === 0)
        return Decoration.none
      const selected = popup.items[popup.selectedIndex]
      if (
        !selected ||
        selected.span.from < 0 ||
        selected.span.from >= selected.span.to ||
        selected.span.to > state.doc.length
      ) {
        return Decoration.none
      }
      return Decoration.set([
        Decoration.mark({ class: 'verbex-link-suggest-highlight' }).range(
          selected.span.from,
          selected.span.to,
        ),
      ])
    },
  )

  // After the plugin is unloaded the extension stays in old editors; let the
  // key pass through and drop any popup that is still open.
  const passThroughWhenInactive = (view: EditorView): boolean => {
    if (ports.isActive()) return false
    if (view.state.field(linkSuggestField, false)) {
      view.dispatch({ effects: closePopupEffect.of(null) })
    }
    return true
  }

  const linkSuggestKeymap = createLinkSuggestKeymap(
    linkSuggestField,
    moveSelectionEffect,
    passThroughWhenInactive,
    applyCandidate,
    getInfo,
    ports,
    viewToControllerMap,
  )
  const plugin = ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof runtimeTimers.setTimeout> | null = null
      private pendingPause: {
        doc: Text
        selection: EditorSelection
        cursor: number
      } | null = null
      private shown = new ShownAutoSuggestions()
      private compositionHighlight = new CompositionHighlight(
        this.view,
        linkSuggestField,
        showHighlightEffect,
        this.shown,
        () => !this.destroyed && ports.isActive(),
      )
      private controller: AbortController | null = null
      private generation = 0
      private destroyed = false
      private registeredEditor: Editor | null = null
      private lastSourcePath: string | null = null
      private proseBaseDoc: Text | null = null
      private proseMinChangedLine = Number.POSITIVE_INFINITY
      private readonly onScroll: () => void

      constructor(private readonly view: EditorView) {
        this.proseBaseDoc = view.state.doc
        this.syncEditorRegistration()
        this.syncSourceRetention(view.state)
        viewToControllerMap.set(view, {
          triggerCommand: () => {
            void this.runCommandSearch().catch(() => undefined)
          },
          close: () => {
            this.cancelPending()
            this.closePopupIfOpen()
          },
        })
        this.onScroll = () => {
          if (this.view.state.field(linkSuggestField, false)) {
            this.cancelPending()
            this.closePopupIfOpen()
          }
        }
        view.scrollDOM.addEventListener('scroll', this.onScroll, {
          passive: true,
        })
      }

      update(update: ViewUpdate): void {
        this.syncEditorRegistration()
        this.syncSourceRetention(update.state)

        if (update.docChanged) {
          this.shown.mapChanges(update.changes)
          if (!this.proseBaseDoc) {
            this.proseBaseDoc = update.startState.doc
          }
          update.changes.iterChangedRanges((fromA) => {
            const lineNum = update.startState.doc.lineAt(fromA).number
            if (lineNum < this.proseMinChangedLine) {
              this.proseMinChangedLine = lineNum
            }
          })
        }

        if (update.focusChanged && !this.view.hasFocus) {
          this.cancelPending()
          const scheduledKey =
            this.view.state.field(linkSuggestField, false)?.tooltipKey ?? null
          queueMicrotask(() => {
            if (this.destroyed || this.view.hasFocus) return
            const current = this.view.state.field(linkSuggestField, false)
            if ((current?.tooltipKey ?? null) !== scheduledKey) return
            this.closePopupIfOpen()
          })
          return
        }

        if (!update.docChanged && !update.selectionSet) return

        if (
          !update.docChanged &&
          this.pendingPause &&
          caretStillAt(
            update.state.selection,
            this.pendingPause.selection,
            this.pendingPause.cursor,
          )
        )
          return

        this.cancelPending()
        if (!update.docChanged) return
        if (!ports.isActive()) return

        const linkSettings = ports.getSettings().verbex.linkSuggestions
        if (!linkSettings.auto) return

        if (!update.transactions.some((tr) => tr.isUserEvent('input.type')))
          return
        if (update.state.readOnly) return
        const cursor = resolvePauseCursor({
          selection: update.state.selection,
          composeChange: compositionChange(update.transactions, update.changes),
        })
        if (cursor === null) return
        this.pendingPause = {
          doc: update.state.doc,
          selection: update.state.selection,
          cursor,
        }

        this.timer = runtimeTimers.setTimeout(() => {
          this.timer = null
          void this.runAutoSearch().catch(() => undefined)
        }, linkSettings.delayMs)
      }

      destroy(): void {
        this.destroyed = true
        this.cancelPending()
        this.compositionHighlight.destroy()
        this.proseBaseDoc = null
        this.view.scrollDOM.removeEventListener('scroll', this.onScroll)
        if (
          this.registeredEditor &&
          editorToViewMap.get(this.registeredEditor) === this.view
        ) {
          editorToViewMap.delete(this.registeredEditor)
        }
        viewToControllerMap.delete(this.view)
        if (this.lastSourcePath) {
          ports.service.releaseSource(this.lastSourcePath)
          this.lastSourcePath = null
        }
      }

      handleCompositionStart(): void {
        this.cancelPending()
        this.closePopupIfOpen()
      }

      handleCompositionEnd(): void {
        this.compositionHighlight.end()
      }

      handleMouseDown(event: MouseEvent): void {
        const popup = this.view.state.field(linkSuggestField, false)
        if (!popup) return
        const tooltipDom = activeTooltipDomByView.get(this.view)
        if (
          tooltipDom &&
          event.target instanceof Node &&
          tooltipDom.contains(event.target)
        ) {
          return
        }
        this.cancelPending()
        this.closePopupIfOpen()
      }

      handleBlur(): void {
        this.cancelPending()
        this.closePopupIfOpen()
      }

      private syncEditorRegistration(): void {
        const editor = getInfo(this.view.state)?.editor ?? null
        if (editor === this.registeredEditor) return
        if (
          this.registeredEditor &&
          editorToViewMap.get(this.registeredEditor) === this.view
        ) {
          editorToViewMap.delete(this.registeredEditor)
        }
        this.registeredEditor = editor
        if (editor) {
          editorToViewMap.set(editor, this.view)
        }
      }

      private syncSourceRetention(state: EditorState): void {
        const currentPath = getInfo(state)?.file?.path ?? null
        if (currentPath === this.lastSourcePath) return
        this.shown.clear()
        if (this.lastSourcePath) {
          ports.service.releaseSource(this.lastSourcePath)
        }
        this.lastSourcePath = currentPath
        if (currentPath) {
          ports.service.retainSource(currentPath)
        }
      }

      private syncProseBlockCache(currentDoc: Text): void {
        if (
          this.proseBaseDoc &&
          this.proseBaseDoc !== currentDoc &&
          Number.isFinite(this.proseMinChangedLine)
        ) {
          carryProseBlockCache(
            this.proseBaseDoc,
            currentDoc,
            this.proseMinChangedLine,
          )
        }
        this.proseBaseDoc = currentDoc
        this.proseMinChangedLine = Number.POSITIVE_INFINITY
      }

      private cancelPending(): void {
        this.pendingPause = null
        if (this.timer) {
          runtimeTimers.clearTimeout(this.timer)
          this.timer = null
        }
        this.generation += 1
        if (this.controller) {
          this.controller.abort()
          this.controller = null
        }
      }

      private closePopupIfOpen(): void {
        if (this.destroyed) return
        if (this.view.state.field(linkSuggestField, false)) {
          this.view.dispatch({ effects: closePopupEffect.of(null) })
        }
      }

      private async runAutoSearch(): Promise<void> {
        const pending = this.pendingPause
        if (!pending) return
        try {
          if (this.destroyed || !ports.isActive()) return
          const linkSettings = ports.getSettings().verbex.linkSuggestions
          if (!linkSettings.auto) return

          const state = this.view.state
          if (
            !this.view.hasFocus ||
            state.readOnly ||
            state.doc !== pending.doc ||
            !caretStillAt(state.selection, pending.selection, pending.cursor)
          ) {
            return
          }

          const file = getInfo(state)?.file
          if (!file || file.extension !== 'md') return
          if (checkOtherSuggestion(this.view.dom.ownerDocument)) return

          const cursorPos = pending.cursor
          const run = findTypedRun(state.doc, cursorPos)
          if (!run) return

          this.syncProseBlockCache(state.doc)
          const prose = checkProseContext(state.doc, cursorPos, {
            runFrom: run.from,
            runTo: run.to,
            mode: 'auto',
          })
          if (!prose.isProse) return

          const doc = state.doc
          const sourcePath = file.path
          const myGen = ++this.generation
          const controller = new AbortController()
          this.controller = controller

          const result = await ports.service.search({
            mode: 'auto',
            sourcePath,
            run,
            limit: linkSettings.limit,
            signal: controller.signal,
          })

          if (
            this.destroyed ||
            !ports.isActive() ||
            !ports.getSettings().verbex.linkSuggestions.auto ||
            myGen !== this.generation ||
            controller.signal.aborted ||
            !result ||
            result.items.length === 0
          ) {
            return
          }

          const latest = this.view.state
          if (
            latest.doc !== doc ||
            latest.readOnly ||
            !caretStillAt(latest.selection, pending.selection, cursorPos) ||
            !this.view.hasFocus ||
            getInfo(latest)?.file?.path !== sourcePath ||
            checkOtherSuggestion(this.view.dom.ownerDocument)
          ) {
            return
          }

          if (this.compositionHighlight.alreadyShown(result.items)) return
          const tooltipKey = {}
          const composingNow =
            this.view.composing || this.view.compositionStarted
          this.view.dispatch({
            effects: openPopupEffect.of({
              mode: 'auto',
              generation: myGen,
              tooltipKey,
              sourcePath,
              doc,
              cursorPos,
              items: result.items,
              gatedPaths: result.gatedPaths,
              selectedIndex: 0,
              footerNotice: result.footerNotice,
              message: null,
              suppressHighlight: composingNow,
            }),
          })
          if (!composingNow) {
            this.compositionHighlight.recordItems(tooltipKey, result.items)
          }
        } finally {
          if (this.pendingPause === pending) this.pendingPause = null
        }
      }

      private async runCommandSearch(): Promise<void> {
        if (this.destroyed || !ports.isActive()) return
        if (this.view.composing || this.view.compositionStarted) return
        this.cancelPending()

        const state = this.view.state
        if (state.readOnly) return
        const file = getInfo(state)?.file
        if (!file || file.extension !== 'md') return

        const sourcePath = file.path
        const doc = state.doc
        const myGen = ++this.generation

        if (state.selection.ranges.length !== 1) {
          this.openMessagePopup(
            myGen,
            sourcePath,
            doc,
            state.selection.main.head,
            t('linkSuggestions.errors.selectionInvalid'),
          )
          return
        }

        const sel = state.selection.main
        const cursorPos = sel.to

        if (!sel.empty) {
          const sameLine =
            doc.lineAt(sel.from).number === doc.lineAt(sel.to).number
          const text = doc.sliceString(sel.from, sel.to)
          if (!sameLine || text.length > MAX_SELECTION_COMMAND_CHARS) {
            this.openMessagePopup(
              myGen,
              sourcePath,
              doc,
              cursorPos,
              t('linkSuggestions.errors.selectionInvalid'),
            )
            return
          }
          this.syncProseBlockCache(doc)
          const prose = checkSelectionProseContext(doc, sel.from, sel.to, {
            mode: 'command',
          })
          if (!prose.isProse) {
            this.openMessagePopup(
              myGen,
              sourcePath,
              doc,
              cursorPos,
              t('linkSuggestions.errors.cannotLinkHere'),
            )
            return
          }
          await this.executeCommandSearch({
            myGen,
            sourcePath,
            doc,
            cursorPos,
            run: {
              from: sel.from,
              to: sel.to,
              text,
              words: [{ from: sel.from, to: sel.to, text }],
            },
            selection: { from: sel.from, to: sel.to, text },
          })
          return
        }

        const run = findTypedRun(doc, cursorPos)
        if (!run) {
          this.syncProseBlockCache(doc)
          const prose = checkProseContext(doc, cursorPos, { mode: 'command' })
          this.openMessagePopup(
            myGen,
            sourcePath,
            doc,
            cursorPos,
            prose.isProse
              ? t('linkSuggestions.errors.noQuery')
              : t('linkSuggestions.errors.cannotLinkHere'),
          )
          return
        }

        this.syncProseBlockCache(doc)
        const prose = checkProseContext(doc, cursorPos, {
          runFrom: run.from,
          runTo: run.to,
          mode: 'command',
        })
        if (!prose.isProse) {
          this.openMessagePopup(
            myGen,
            sourcePath,
            doc,
            cursorPos,
            t('linkSuggestions.errors.cannotLinkHere'),
          )
          return
        }

        await this.executeCommandSearch({
          myGen,
          sourcePath,
          doc,
          cursorPos,
          run,
          selection: null,
        })
      }

      private async executeCommandSearch(input: {
        myGen: number
        sourcePath: string
        doc: Text
        cursorPos: number
        run: {
          from: number
          to: number
          text: string
          words: { from: number; to: number; text: string }[]
        }
        selection: { from: number; to: number; text: string } | null
      }): Promise<void> {
        const controller = new AbortController()
        this.controller = controller
        const limit = ports.getSettings().verbex.linkSuggestions.limit

        const result = await ports.service.search({
          mode: 'command',
          sourcePath: input.sourcePath,
          run: input.run,
          selection: input.selection,
          limit,
          signal: controller.signal,
        })

        if (
          this.destroyed ||
          !ports.isActive() ||
          input.myGen !== this.generation ||
          controller.signal.aborted ||
          !result
        ) {
          return
        }

        const latest = this.view.state
        if (
          latest.doc !== input.doc ||
          latest.readOnly ||
          this.view.composing ||
          this.view.compositionStarted ||
          getInfo(latest)?.file?.path !== input.sourcePath ||
          checkOtherSuggestion(this.view.dom.ownerDocument)
        ) {
          return
        }

        this.view.dispatch({
          effects: openPopupEffect.of({
            mode: 'command',
            generation: input.myGen,
            tooltipKey: {},
            sourcePath: input.sourcePath,
            doc: input.doc,
            cursorPos: input.cursorPos,
            items: result.items,
            gatedPaths: [],
            selectedIndex: 0,
            footerNotice: result.footerNotice,
            message:
              result.items.length === 0
                ? t('linkSuggestions.errors.noMatches')
                : null,
          }),
        })
      }

      private openMessagePopup(
        generation: number,
        sourcePath: string,
        doc: Text,
        cursorPos: number,
        message: string,
      ): void {
        if (
          this.destroyed ||
          !ports.isActive() ||
          this.view.composing ||
          this.view.compositionStarted ||
          checkOtherSuggestion(this.view.dom.ownerDocument)
        ) {
          return
        }
        this.view.dispatch({
          effects: openPopupEffect.of({
            mode: 'command',
            generation,
            tooltipKey: {},
            sourcePath,
            doc,
            cursorPos,
            items: [],
            gatedPaths: [],
            selectedIndex: 0,
            footerNotice: null,
            message,
          }),
        })
      }
    },
    {
      eventHandlers: {
        compositionstart() {
          this.handleCompositionStart()
        },
        compositionend() {
          this.handleCompositionEnd()
        },
        mousedown(event) {
          this.handleMouseDown(event)
        },
        blur() {
          this.handleBlur()
        },
      },
    },
  )

  return [
    linkSuggestField,
    tooltipFacet,
    highlightFacet,
    linkSuggestKeymap,
    plugin,
  ]
}
