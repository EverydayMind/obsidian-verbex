import { useCallback, useEffect, useRef, useState } from 'react'

import { useSettings } from '../../../contexts/settings-context'
import type { ConventionsAnalysis } from '../../../core/vault-conventions/conventionsObservations'
import type { RegisteredConventionsRead } from '../../../core/vault-conventions/VaultConventionsService'
import { t } from '../../../i18n'
import type VerbexPlugin from '../../../main'
import { ObsidianButton } from '../../common/ObsidianButton'
import { ObsidianSetting } from '../../common/ObsidianSetting'
import { ObsidianToggle } from '../../common/ObsidianToggle'
import { openVaultConventionsModal } from '../../vault-conventions/ConventionsModal'
import {
  formatObservedStatus,
  formatRegisteredStatus,
} from '../../vault-conventions/conventionsUiSummary'

type Props = { plugin: VerbexPlugin }

export function VaultConventionsSection({ plugin }: Props) {
  const { settings, setSettings } = useSettings()
  const service = plugin.verbexController.vaultConventions
  const [registered, setRegistered] =
    useState<RegisteredConventionsRead | null>(null)
  // The observation scan is not run on open: only the button computes it.
  const [analysis, setAnalysis] = useState<ConventionsAnalysis | null>(null)

  const mounted = useRef(true)
  const refresh = useCallback(() => {
    void service
      .readRegistered()
      .then((result) => {
        if (mounted.current) setRegistered(result)
      })
      .catch(() => undefined)
  }, [service])

  useEffect(() => {
    mounted.current = true
    refresh()
    return () => {
      mounted.current = false
    }
  }, [refresh])

  const update = (next: Partial<typeof settings.verbex.conventions>) =>
    setSettings({
      ...settings,
      verbex: {
        ...settings.verbex,
        conventions: { ...settings.verbex.conventions, ...next },
      },
    })

  return (
    <div className="verbex-settings-section">
      <h2 className="verbex-settings-header">
        {t('ui.vaultConventions.title')}
      </h2>
      <ObsidianSetting
        name={t('ui.vaultConventions.enabledName')}
        desc={t('ui.vaultConventions.enabledDesc')}
      >
        <ObsidianToggle
          value={settings.verbex.conventions.enabled}
          onChange={(enabled) => void update({ enabled })}
        />
      </ObsidianSetting>
      <ObsidianSetting
        name={t('ui.vaultConventions.observedName')}
        desc={t('ui.vaultConventions.observedDesc')}
      >
        <ObsidianToggle
          value={settings.verbex.conventions.observed}
          onChange={(observed) => void update({ observed })}
        />
      </ObsidianSetting>
      <ObsidianSetting
        name={t('ui.vaultConventions.windowName')}
        desc={`${formatRegisteredStatus(registered)} · ${formatObservedStatus(analysis)}`}
      >
        <ObsidianButton
          text={t('ui.vaultConventions.analyzeButton')}
          onClick={() => setAnalysis(service.getAnalysis(settings))}
        />
        <ObsidianButton
          text={t('ui.vaultConventions.openButton')}
          cta
          onClick={() => openVaultConventionsModal(plugin, undefined, refresh)}
        />
      </ObsidianSetting>
      <div className="setting-item-description verbex-conventions-hint">
        {t('ui.vaultConventions.folderInstructionsDiff')}
      </div>
    </div>
  )
}
