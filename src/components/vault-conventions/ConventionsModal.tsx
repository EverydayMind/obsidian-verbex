import type { App } from 'obsidian'

import { t } from '../../i18n'
import type VerbexPlugin from '../../main'
import { ReactModal } from '../common/ReactModal'
import { ConfirmModal } from '../modals/ConfirmModal'

import {
  ConventionsEditor,
  type ConventionsEditorProps,
} from './ConventionsEditor'

/** The vault conventions window. Closing with unsaved changes asks first. */
export class ConventionsModal extends ReactModal<ConventionsEditorProps> {
  private readonly dirtyRef: { current: boolean }

  private readonly onClosed?: () => void

  constructor(
    app: App,
    plugin: VerbexPlugin,
    initialFolder?: string,
    onClosed?: () => void,
  ) {
    const dirtyRef = { current: false }
    super({
      app,
      Component: ConventionsEditor,
      props: {
        app,
        service: plugin.verbexController.vaultConventions,
        getSettings: () => plugin.settings,
        isMutationInProgress: () =>
          plugin.verbexController.mutationWorkInProgress,
        initialFolder,
        dirtyRef,
      },
      options: { title: t('ui.vaultConventions.title') },
    })
    this.dirtyRef = dirtyRef
    this.onClosed = onClosed
    this.modalEl.addClass('verbex-conventions-modal-shell')
  }

  onClose() {
    super.onClose()
    this.onClosed?.()
  }

  close() {
    if (!this.dirtyRef.current) {
      super.close()
      return
    }
    new ConfirmModal(this.app, {
      title: t('ui.vaultConventions.unsavedTitle'),
      message: t('ui.vaultConventions.unsavedMessage'),
      ctaText: t('ui.vaultConventions.discardAndClose'),
      onConfirm: () => {
        this.dirtyRef.current = false
        super.close()
      },
    }).open()
  }
}

export function openVaultConventionsModal(
  plugin: VerbexPlugin,
  initialFolder?: string,
  onClosed?: () => void,
): void {
  new ConventionsModal(plugin.app, plugin, initialFolder, onClosed).open()
}
