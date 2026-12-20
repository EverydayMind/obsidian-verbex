import { App, Modal } from 'obsidian'
import type { Root } from 'react-dom/client'

import { AppProvider } from '../../contexts/app-context'
import { t } from '../../i18n'
import { createPluginRoot } from '../../utils/react/pluginReactRoots'
import { ChangeApproval } from '../../verbex/types'

import { BatchRequest, VerbexBatchDiffReview } from './VerbexBatchDiffReview'

/**
 * Hosts VerbexBatchDiffReview for a multi-file change set. Closing without a
 * decision rejects every change so nothing is applied by accident.
 */
export class VerbexBatchDiffModal extends Modal {
  private root: Root | null = null
  private resolved = false

  constructor(
    app: App,
    private readonly requests: BatchRequest[],
    private readonly resolve: (approvals: ChangeApproval[]) => void,
    private readonly signal?: AbortSignal,
  ) {
    super(app)
  }

  private readonly abort = (): void => {
    this.finish(
      this.requests.map((req) => ({
        changeId: req.change.id,
        status: 'rejected',
        rejectedBy: 'user',
        approvedHunks: [],
        rejectedHunks: [],
        reason: 'Stopped before review; change was not applied.',
      })),
    )
  }

  onOpen(): void {
    if (this.signal?.aborted) {
      this.abort()
      return
    }
    this.signal?.addEventListener('abort', this.abort, { once: true })
    this.titleEl.setText(
      t('ui.VerbexBatchDiffModal.title', { p0: this.requests.length }),
    )
    this.root = createPluginRoot(this.contentEl)
    this.root.render(
      <AppProvider app={this.app}>
        <VerbexBatchDiffReview
          requests={this.requests}
          onResolve={(approvals) => this.finish(approvals)}
        />
      </AppProvider>,
    )
  }

  private finish(approvals: ChangeApproval[]): void {
    if (this.resolved) return
    this.resolved = true
    this.resolve(approvals)
    this.close()
  }

  onClose(): void {
    this.signal?.removeEventListener('abort', this.abort)
    this.root?.unmount()
    this.root = null
    if (!this.resolved) {
      this.resolved = true
      this.resolve(
        this.requests.map((req) => ({
          changeId: req.change.id,
          status: 'rejected' as const,
          rejectedBy: 'user' as const,
          approvedHunks: [],
          rejectedHunks: [],
          reason: 'Review window closed; change was not applied.',
        })),
      )
    }
  }
}
