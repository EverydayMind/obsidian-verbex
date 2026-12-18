import type { App } from 'obsidian'

import { useSettings } from '../../../contexts/settings-context'
import { t } from '../../../i18n'
import type { VerbexSettings } from '../../../settings/schema/setting.types'
import { ObsidianDropdown } from '../../common/ObsidianDropdown'
import { ObsidianSetting } from '../../common/ObsidianSetting'
import { ObsidianTextInput } from '../../common/ObsidianTextInput'
import { ObsidianToggle } from '../../common/ObsidianToggle'

import { LinkSuggestKeysSetting } from './LinkSuggestKeysSetting'

type LinkSuggestionsSettings = VerbexSettings['verbex']['linkSuggestions']

function parseIntInRange(
  value: string,
  min: number,
  max: number,
): number | null {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number.parseInt(trimmed, 10)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return null
  }
  return parsed
}

function getLinkTextOptions(): Record<
  LinkSuggestionsSettings['linkText'],
  string
> {
  return {
    typed: t('settings.linkSuggestions.linkText.options.typed'),
    title: t('settings.linkSuggestions.linkText.options.title'),
  }
}

export function LinkSuggestionsSection({ app }: { app: App }) {
  const { settings, setSettings } = useSettings()
  const linkSuggestions = settings.verbex.linkSuggestions

  const update = async (next: Partial<LinkSuggestionsSettings>) => {
    await setSettings({
      ...settings,
      verbex: {
        ...settings.verbex,
        linkSuggestions: { ...linkSuggestions, ...next },
      },
    })
  }

  return (
    <div className="verbex-settings-section">
      <h2 className="verbex-settings-header">
        {t('settings.linkSuggestions.title')}
      </h2>

      <ObsidianSetting
        name={t('settings.linkSuggestions.auto.name')}
        desc={t('settings.linkSuggestions.auto.desc')}
      >
        <ObsidianToggle
          value={linkSuggestions.auto}
          onChange={(auto) => void update({ auto })}
        />
      </ObsidianSetting>

      <ObsidianSetting
        name={t('settings.linkSuggestions.commandHint.name')}
        desc={t('settings.linkSuggestions.commandHint.desc', {
          command: t('linkSuggestions.commandName'),
        })}
      />

      <LinkSuggestKeysSetting app={app} />

      <ObsidianSetting
        name={t('settings.linkSuggestions.delayMs.name')}
        desc={t('settings.linkSuggestions.delayMs.desc')}
      >
        <ObsidianTextInput
          type="number"
          value={String(linkSuggestions.delayMs)}
          onChange={(value) => {
            const parsed = parseIntInRange(value, 300, 3000)
            if (parsed !== null) {
              void update({ delayMs: parsed })
            }
          }}
        />
      </ObsidianSetting>

      <ObsidianSetting
        name={t('settings.linkSuggestions.limit.name')}
        desc={t('settings.linkSuggestions.limit.desc')}
      >
        <ObsidianTextInput
          type="number"
          value={String(linkSuggestions.limit)}
          onChange={(value) => {
            const parsed = parseIntInRange(value, 1, 8)
            if (parsed !== null) {
              void update({ limit: parsed })
            }
          }}
        />
      </ObsidianSetting>

      <ObsidianSetting
        name={t('settings.linkSuggestions.linkText.name')}
        desc={t('settings.linkSuggestions.linkText.desc')}
      >
        <ObsidianDropdown
          value={linkSuggestions.linkText}
          options={getLinkTextOptions()}
          onChange={(value) => {
            void update({
              linkText: value as LinkSuggestionsSettings['linkText'],
            })
          }}
        />
      </ObsidianSetting>
    </div>
  )
}
