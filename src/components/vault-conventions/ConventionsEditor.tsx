import type { App } from 'obsidian'
import { useEffect, useState } from 'react'

import {
  updateFolderDraft,
  updatePropertyDraft,
  updateTagDraft,
} from '../../core/vault-conventions/conventionsUiDraft'
import type { VaultConventionsService } from '../../core/vault-conventions/VaultConventionsService'
import { t } from '../../i18n'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import { ConfirmModal } from '../modals/ConfirmModal'

import { ConventionsFoldersTab } from './ConventionsFoldersTab'
import { ConventionsPreviewTab } from './ConventionsPreviewTab'
import { ConventionsPropertiesTab } from './ConventionsPropertiesTab'
import { ConventionsRulesTab } from './ConventionsRulesTab'
import { ConventionsTagsTab } from './ConventionsTagsTab'
import { fileStatusLabel } from './conventionsUiSummary'
import { useConventionsEditor } from './useConventionsEditor'

export type ConventionsEditorProps = {
  app: App
  service: VaultConventionsService
  getSettings: () => VerbexSettings
  isMutationInProgress: () => boolean
  initialFolder?: string
  /** The modal reads this when it is asked to close. */
  dirtyRef: { current: boolean }
  onClose: () => void
}

type TabId = 'folders' | 'properties' | 'tags' | 'rules' | 'preview'
const TABS: { id: TabId; label: () => string }[] = [
  { id: 'folders', label: () => t('ui.vaultConventions.tabs.folders') },
  { id: 'properties', label: () => t('ui.vaultConventions.tabs.properties') },
  { id: 'tags', label: () => t('ui.vaultConventions.tabs.tags') },
  { id: 'rules', label: () => t('ui.vaultConventions.tabs.rules') },
  { id: 'preview', label: () => t('ui.vaultConventions.tabs.preview') },
]

export function ConventionsEditor({
  app,
  service,
  getSettings,
  isMutationInProgress,
  initialFolder,
  dirtyRef,
  onClose,
}: ConventionsEditorProps) {
  const editor = useConventionsEditor({
    app,
    service,
    getSettings,
    isMutationInProgress,
  })
  const [tab, setTab] = useState<TabId>('folders')
  const { loaded, draft, analysis, fieldErrors, readOnly } = editor

  useEffect(() => {
    dirtyRef.current = editor.dirty
    return () => {
      dirtyRef.current = false
    }
  }, [dirtyRef, editor.dirty])

  if (!loaded) return <div className="verbex-conventions-modal" />

  const banner =
    loaded.mode === 'unknown_version'
      ? t('ui.vaultConventions.readOnlyUnknownVersionBanner')
      : loaded.mode === 'invalid'
        ? t('ui.vaultConventions.readOnlyInvalidBanner', {
            status: fileStatusLabel(loaded.status ?? 'invalid'),
          })
        : loaded.mode === 'read_error'
          ? t('ui.vaultConventions.statusFileErrorShort')
          : null

  const reload = () => {
    if (!editor.dirty) {
      void editor.reload()
      return
    }
    new ConfirmModal(app, {
      title: t('ui.vaultConventions.unsavedTitle'),
      message: t('ui.vaultConventions.reloadConfirmMessage'),
      ctaText: t('ui.vaultConventions.reloadConfirmCta'),
      onConfirm: () => void editor.reload(),
    }).open()
  }

  return (
    <div className="verbex-conventions-modal">
      <div className="verbex-conventions-hint">
        {t('ui.vaultConventions.chatHint')}
      </div>
      {banner && (
        <div className="verbex-conventions-banner" role="alert">
          {banner}
          {loaded.reason && (
            <details>
              <summary>{t('ui.vaultConventions.rawReasonSummary')}</summary>
              {loaded.reason}
            </details>
          )}
        </div>
      )}
      {editor.generalErrors.map((message) => (
        <div key={message} className="verbex-conventions-field-error">
          {message}
        </div>
      ))}
      <div
        className="verbex-conventions-tabs"
        role="tablist"
        aria-label={t('ui.vaultConventions.tabs.ariaLabel')}
      >
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'is-active' : ''}
            onClick={() => setTab(id)}
          >
            {label()}
          </button>
        ))}
      </div>
      <div className="verbex-conventions-body">
        {tab === 'folders' && (
          <ConventionsFoldersTab
            app={app}
            initialDoc={loaded.doc}
            analysis={analysis}
            draft={draft}
            readOnly={readOnly}
            initialFolder={initialFolder}
            fieldErrors={fieldErrors}
            onUpdateFolder={(path, updater) =>
              editor.setDraft((prev) => updateFolderDraft(prev, path, updater))
            }
          />
        )}
        {tab === 'properties' && (
          <ConventionsPropertiesTab
            initialDoc={loaded.doc}
            analysis={analysis}
            draft={draft}
            readOnly={readOnly}
            fieldErrors={fieldErrors}
            onUpdateProperty={(key, updater) =>
              editor.setDraft((prev) => updatePropertyDraft(prev, key, updater))
            }
          />
        )}
        {tab === 'tags' && (
          <ConventionsTagsTab
            initialDoc={loaded.doc}
            analysis={analysis}
            draft={draft}
            readOnly={readOnly}
            fieldErrors={fieldErrors}
            onUpdateTag={(tag, updater) =>
              editor.setDraft((prev) => updateTagDraft(prev, tag, updater))
            }
          />
        )}
        {tab === 'rules' && (
          <ConventionsRulesTab
            rules={draft.rules}
            initialRules={loaded.doc?.rules ?? []}
            readOnly={readOnly}
            fieldErrors={fieldErrors}
            onChange={(rules) =>
              editor.setDraft((prev) => ({ ...prev, rules }))
            }
          />
        )}
        {tab === 'preview' && (
          <ConventionsPreviewTab
            app={app}
            service={service}
            getSettings={getSettings}
            revision={loaded.sha}
          />
        )}
      </div>
      <div className="modal-button-container">
        {loaded.mode === 'invalid' && (
          <button
            type="button"
            className="mod-warning"
            disabled={editor.saving || editor.reloading}
            onClick={() => void editor.backupAndReset()}
          >
            {t('ui.vaultConventions.backupResetButton')}
          </button>
        )}
        <button type="button" disabled={editor.saving} onClick={reload}>
          {t('ui.vaultConventions.reloadButton')}
        </button>
        <button
          type="button"
          className="mod-cta"
          disabled={!editor.dirty || readOnly}
          onClick={() => void editor.save()}
        >
          {editor.saving
            ? t('ui.vaultConventions.savingButton')
            : t('ui.vaultConventions.saveButton')}
        </button>
        <button type="button" className="mod-cancel" onClick={onClose}>
          {t('ui.vaultConventions.closeButton')}
        </button>
      </div>
    </div>
  )
}
