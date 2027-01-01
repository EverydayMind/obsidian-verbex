import { App, Modal } from 'obsidian'

import type {
  TextGenerationDescription,
  TextGenerationFormat,
} from '../../../contracts/text-generation-v1'
import { t } from '../../i18n'
import { formatPluginLabel } from '../../provider/interop/pluginDisplayName'

export type TextGenerationApprovalDecision = 'allow' | 'reject'

export type TextGenerationApprovalRequest = {
  callerPluginId: string
  callerPluginName: string
  modelName: string
  providerLabel: string
  location: TextGenerationDescription['location']
  systemPrompt?: string
  userPrompt: string
  responseFormat?: TextGenerationFormat
  schemaUse: 'enforced' | 'hint' | 'not-sent'
  sourcePaths: readonly string[]
  /** Left out if the service takes no limit. */
  maxOutputTokens?: number
}

function locationText(location: TextGenerationDescription['location']): string {
  switch (location) {
    case 'local':
      return t('ui.textGeneration.approval.locationLocal')
    case 'external':
      return t('ui.textGeneration.approval.locationExternal')
    case 'unknown':
      return t('ui.textGeneration.approval.locationUnknown')
  }
}

function formatText(request: TextGenerationApprovalRequest): string {
  if (request.responseFormat?.type !== 'json_schema')
    return t('ui.textGeneration.approval.formatText')
  const { name } = request.responseFormat
  switch (request.schemaUse) {
    case 'enforced':
      return t('ui.textGeneration.approval.formatJsonSchema', { name })
    case 'hint':
      return t('ui.textGeneration.approval.formatJsonSchemaHint', { name })
    case 'not-sent':
      return t('ui.textGeneration.approval.formatJsonSchemaNotSent')
  }
}

function appendScrollableText(
  container: HTMLElement,
  heading: string,
  text: string,
): void {
  container.createEl('h4', { text: heading })
  container.createEl('pre', { text, cls: 'verbex-textgen-prompt' })
}

class TextGenerationApprovalModal extends Modal {
  private settled = false
  private cancelButton?: HTMLButtonElement
  private readonly onAbort = () => this.finish('reject')
  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') this.finish('reject')
  }

  constructor(
    app: App,
    private readonly request: TextGenerationApprovalRequest,
    private readonly resolve: (
      decision: TextGenerationApprovalDecision,
    ) => void,
    private readonly signal?: AbortSignal,
  ) {
    super(app)
  }

  /** After onOpen, Obsidian moves the focus to the first control: Send. */
  open(): void {
    super.open()
    // The dialog stays at its top, where it says who asks.
    this.cancelButton?.focus({ preventScroll: true })
  }

  onOpen(): void {
    const { request } = this
    this.titleEl.setText(t('ui.textGeneration.approval.title'))

    const facts = this.contentEl.createEl('dl', { cls: 'verbex-textgen-facts' })
    const addRow = (label: string, value: string): void => {
      facts.createEl('dt', { text: label })
      facts.createEl('dd', { text: value })
    }
    addRow(
      t('ui.textGeneration.approval.caller'),
      formatPluginLabel(request.callerPluginId, request.callerPluginName),
    )
    addRow(
      t('ui.textGeneration.approval.modelAndProvider'),
      `${request.modelName} · ${request.providerLabel}`,
    )
    addRow(
      t('ui.textGeneration.approval.destination'),
      locationText(request.location),
    )
    addRow(t('ui.textGeneration.approval.format'), formatText(request))
    addRow(
      t('ui.textGeneration.approval.maxOutputTokens'),
      request.maxOutputTokens === undefined
        ? t('ui.textGeneration.approval.tokensByService')
        : t('ui.textGeneration.approval.tokensValue', {
            count: request.maxOutputTokens,
          }),
    )

    this.contentEl.createEl('h4', {
      text: t('ui.textGeneration.approval.sourceNotes'),
    })
    if (request.sourcePaths.length === 0) {
      this.contentEl.createEl('p', {
        text: t('ui.textGeneration.approval.sourceNotesNone'),
      })
    } else {
      const list = this.contentEl.createEl('ul')
      for (const path of request.sourcePaths) {
        list.createEl('li', { text: path })
      }
    }

    if (request.systemPrompt) {
      appendScrollableText(
        this.contentEl,
        t('ui.textGeneration.approval.systemPrompt', {
          count: request.systemPrompt.length,
        }),
        request.systemPrompt,
      )
    }
    appendScrollableText(
      this.contentEl,
      t('ui.textGeneration.approval.userPrompt', {
        count: request.userPrompt.length,
      }),
      request.userPrompt,
    )
    if (
      request.responseFormat?.type === 'json_schema' &&
      request.schemaUse !== 'not-sent'
    ) {
      const serialized = JSON.stringify(request.responseFormat.schema, null, 2)
      appendScrollableText(
        this.contentEl,
        t('ui.textGeneration.approval.schema', { count: serialized.length }),
        serialized,
      )
    }

    const actions = this.contentEl.createDiv({ cls: 'modal-button-container' })
    const sendButton = actions.createEl('button', {
      text: t('ui.textGeneration.approval.send'),
      cls: 'mod-cta',
    })
    sendButton.addEventListener('click', () => this.finish('allow'))
    const cancelButton = actions.createEl('button', {
      text: t('ui.textGeneration.approval.cancel'),
    })
    cancelButton.addEventListener('click', () => this.finish('reject'))
    this.cancelButton = cancelButton

    this.contentEl.addEventListener('keydown', this.onKeyDown)
    if (this.signal?.aborted) this.onAbort()
    else this.signal?.addEventListener('abort', this.onAbort, { once: true })
  }

  private finish(decision: TextGenerationApprovalDecision): void {
    if (this.settled) return
    this.settled = true
    this.resolve(decision)
    this.close()
  }

  onClose(): void {
    this.contentEl.removeEventListener('keydown', this.onKeyDown)
    this.signal?.removeEventListener('abort', this.onAbort)
    if (!this.settled) {
      this.settled = true
      this.resolve('reject')
    }
    this.contentEl.empty()
  }
}

export function requestTextGenerationApproval(
  app: App,
  request: TextGenerationApprovalRequest,
  signal?: AbortSignal,
): Promise<TextGenerationApprovalDecision> {
  if (signal?.aborted) return Promise.resolve('reject')
  // Not trackApprovalWait: that line of the chat is about its own requests.
  return new Promise((resolve) =>
    new TextGenerationApprovalModal(app, request, resolve, signal).open(),
  )
}
