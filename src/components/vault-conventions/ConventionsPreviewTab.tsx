import type { App } from 'obsidian'
import { useEffect, useState } from 'react'

import type { VaultConventionsService } from '../../core/vault-conventions/VaultConventionsService'
import { t } from '../../i18n'
import type { VerbexSettings } from '../../settings/schema/setting.types'

import {
  type ConventionsPreview,
  buildConventionsPreview,
} from './conventionsUiPreview'

type Props = {
  app: App
  service: VaultConventionsService
  getSettings: () => VerbexSettings
  /** Changes when the saved file changes, so the preview refreshes. */
  revision: string | null
}

export function ConventionsPreviewTab({
  app,
  service,
  getSettings,
  revision,
}: Props) {
  const [request, setRequest] = useState('')
  const [notePath, setNotePath] = useState('')
  const [preview, setPreview] = useState<ConventionsPreview | null>(null)

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      void buildConventionsPreview({
        app,
        service,
        settings: getSettings(),
        request,
        notePath,
      })
        .then((next) => {
          if (!cancelled) setPreview(next)
        })
        .catch(() => {
          if (!cancelled)
            setPreview({ text: null, inputBudget: 0, noteNotFound: false })
        })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [app, getSettings, notePath, request, revision, service])

  return (
    <div className="verbex-conventions-tab">
      <label className="verbex-conventions-field">
        <span>{t('ui.vaultConventions.previewRequestLabel')}</span>
        <input
          type="text"
          placeholder={t('ui.vaultConventions.previewRequestPlaceholder')}
          value={request}
          onChange={(event) => setRequest(event.currentTarget.value)}
        />
      </label>
      <label className="verbex-conventions-field">
        <span>{t('ui.vaultConventions.previewNoteLabel')}</span>
        <input
          type="text"
          placeholder={t('ui.vaultConventions.previewNotePlaceholder')}
          value={notePath}
          onChange={(event) => setNotePath(event.currentTarget.value)}
        />
      </label>
      <div className="verbex-conventions-summary">
        {t('ui.vaultConventions.previewUnsavedNote')}
      </div>
      {preview?.noteNotFound && (
        <div className="verbex-conventions-field-error">
          {t('ui.vaultConventions.previewNoteNotFound')}
        </div>
      )}
      {preview && preview.inputBudget > 0 && (
        <div className="verbex-conventions-summary">
          {t('ui.vaultConventions.previewBudgetInfo', {
            budget: preview.inputBudget,
          })}
        </div>
      )}
      {preview &&
        (preview.text ? (
          <pre className="verbex-conventions-preview-text">{preview.text}</pre>
        ) : (
          <div className="verbex-conventions-empty">
            {t('ui.vaultConventions.previewEmpty')}
          </div>
        ))}
    </div>
  )
}
