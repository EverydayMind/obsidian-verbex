import { App } from 'obsidian'
import { useState } from 'react'

import { documentQueue } from '../../../core/rag/documentSources/extractionQueue'
import { t } from '../../../i18n'
import { ObsidianButton } from '../../common/ObsidianButton'
import { ObsidianSetting } from '../../common/ObsidianSetting'

export function DocumentUnfinishedControls({
  app,
  paths,
  refresh,
}: {
  app: App
  paths: string[]
  refresh: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <>
      {paths.map((path) => (
        <ObsidianSetting
          key={path}
          name={path}
          desc={t('ui.DocumentIndexSettings.previousUnfinished')}
        >
          <ObsidianButton
            text={t('ui.DocumentIndexSettings.retryDocument')}
            disabled={busy}
            onClick={() =>
              void (async () => {
                const file = app.vault.getFileByPath(path)
                if (!file) return
                setBusy(true)
                setError('')
                try {
                  await documentQueue(app).enqueue(file, true)
                  documentQueue(app).notify()
                  await refresh()
                } catch (cause) {
                  setError(
                    cause instanceof Error ? cause.message : String(cause),
                  )
                } finally {
                  setBusy(false)
                }
              })()
            }
          />
        </ObsidianSetting>
      ))}
      {error && (
        <div role="status" aria-live="polite">
          {error}
        </div>
      )}
    </>
  )
}
