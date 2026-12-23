import { useState } from 'react'

import { useSettings } from '../../../contexts/settings-context'
import { mayEmbedTextFiles } from '../../../core/rag/documentSources/textFiles'
import { embeddingDestination } from '../../../core/rag/embeddingDestination'
import { t } from '../../../i18n'
import type { TextFileApproval } from '../../../indexing/TextFileApproval'
import { ObsidianSetting } from '../../common/ObsidianSetting'
import { ObsidianToggle } from '../../common/ObsidianToggle'

type Props = {
  approval: Pick<TextFileApproval, 'review' | 'set'>
}

/** CSV, TSV and TXT search; turning it on goes through the explanation. */
export function TextFileIndexSettings({ approval }: Props) {
  const { settings } = useSettings()
  // The toggle shows the saved answer again when the dialog is dismissed.
  const [revision, setRevision] = useState(0)
  const { mode, textFiles } = settings.verbex.search
  const enabled = textFiles.enabled === true
  const destination = embeddingDestination(settings, settings.embeddingModelId)
  const sent = mayEmbedTextFiles(settings, settings.embeddingModelId)
  return (
    <>
      <ObsidianSetting
        name={t('ui.indexApproval.settingName')}
        desc={t('ui.indexApproval.settingDesc')}
      >
        <ObsidianToggle
          key={`text-${revision}`}
          value={enabled}
          onChange={(value) => {
            if (value === enabled) return
            if (!value) return void approval.set(false)
            void approval
              .review()
              .then(() => setRevision((current) => current + 1))
          }}
        />
      </ObsidianSetting>
      {enabled && mode !== 'bm25' && !destination.local && (
        <ObsidianSetting
          name={t('ui.indexApproval.sendName')}
          desc={t('ui.indexApproval.sendDesc', { p0: destination.label })}
        >
          <ObsidianToggle
            value={sent}
            onChange={(value) => {
              if (value !== sent) void approval.set(true, value)
            }}
          />
        </ObsidianSetting>
      )}
    </>
  )
}
