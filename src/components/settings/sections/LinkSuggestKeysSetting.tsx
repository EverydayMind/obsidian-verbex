import { type App, Scope } from 'obsidian'
import { useEffect, useRef, useState } from 'react'

import { useSettings } from '../../../contexts/settings-context'
import { currentLinkSuggestPlatform } from '../../../editor/link-suggest/linkSuggestKeyLabels'
import { keyEventMatchesBinding } from '../../../editor/link-suggest/linkSuggestKeyRunner'
import {
  LINK_SUGGEST_KEY_ACTIONS,
  type LinkSuggestKeyAction,
  type LinkSuggestRecordFailure,
  bindingCandidatesFromKeyEvent,
  defaultLinkSuggestKey,
  findLinkSuggestKeyConflicts,
  formatLinkSuggestBinding,
  isLikelyUnusableOnPlatform,
  isValidLinkSuggestBinding,
  resolveLinkSuggestKeys,
} from '../../../editor/link-suggest/linkSuggestKeys'
import { t } from '../../../i18n'
import { ObsidianButton } from '../../common/ObsidianButton'
import { ObsidianSetting } from '../../common/ObsidianSetting'

const actionName = (action: LinkSuggestKeyAction) =>
  t(`settings.linkSuggestions.keys.${action}.name`)

type Notice = { action: LinkSuggestKeyAction; text: string }

/** One row per key of the link suggestion popup, with a key recorder. */
export function LinkSuggestKeysSetting({ app }: { app: App }) {
  const { settings, setSettings } = useSettings()
  const platform = currentLinkSuggestPlatform()
  const stored = settings.verbex.linkSuggestions.keys
  const resolved = resolveLinkSuggestKeys(stored, platform)
  const [recording, setRecording] = useState<LinkSuggestKeyAction | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const stopRecording = useRef<(() => void) | null>(null)
  // The recorder outlives a render, so it reads the latest values from here.
  const latest = useRef({ settings, setSettings, resolved })
  latest.current = { settings, setSettings, resolved }

  const conflictWith = (action: LinkSuggestKeyAction, binding: string) =>
    LINK_SUGGEST_KEY_ACTIONS.find(
      (other) =>
        other !== action &&
        binding !== '' &&
        latest.current.resolved[other] === binding,
    )

  // Returns false (and says why) when the key is already used by another row.
  const save = (action: LinkSuggestKeyAction, value: string | null) => {
    const binding = value ?? defaultLinkSuggestKey(action, platform)
    const other = conflictWith(action, binding)
    if (other) {
      setNotice({
        action,
        text: t('settings.linkSuggestions.keys.conflictRejected', {
          action: actionName(other),
        }),
      })
      return false
    }
    const { settings: current, setSettings: set } = latest.current
    const linkSuggestions = current.verbex.linkSuggestions
    setNotice(null)
    void set({
      ...current,
      verbex: {
        ...current.verbex,
        linkSuggestions: {
          ...linkSuggestions,
          keys: { ...linkSuggestions.keys, [action]: value },
        },
      },
    })
    return true
  }

  const failureText = (reason: LinkSuggestRecordFailure) =>
    t(`settings.linkSuggestions.keys.failures.${reason}`)

  const startRecording = (action: LinkSuggestKeyAction) => {
    stopRecording.current?.()
    const scope = new Scope()
    let done = false
    const stop = () => {
      if (done) return
      done = true
      app.keymap.popScope(scope)
      stopRecording.current = null
      setRecording(null)
    }
    const fail = (reason: LinkSuggestRecordFailure) =>
      setNotice({ action, text: failureText(reason) })

    scope.register(null, null, (event) => {
      const result = bindingCandidatesFromKeyEvent(
        {
          key: event.key,
          keyCode: event.keyCode,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          isComposing: event.isComposing,
          altGraph: event.getModifierState('AltGraph'),
        },
        platform,
      )
      if (!result.ok) {
        if (result.reason === 'cancel') stop()
        else if (result.reason !== 'modifier_only') fail(result.reason)
        return false
      }
      const usable = result.candidates.filter((c) =>
        isValidLinkSuggestBinding(c, action),
      )
      const picked = usable.find((c) => keyEventMatchesBinding(c, event))
      if (picked === undefined) {
        fail(
          usable.length === 0 && action === 'trigger'
            ? 'needs_modifier'
            : 'unsupported',
        )
      } else if (save(action, picked)) {
        stop()
      }
      return false
    })
    app.keymap.pushScope(scope)
    stopRecording.current = stop
    setNotice(null)
    setRecording(action)
  }

  // Closing the settings window or leaving the tab ends a recording too.
  useEffect(() => () => stopRecording.current?.(), [])

  const conflicts = findLinkSuggestKeyConflicts(resolved)

  return (
    <>
      {LINK_SUGGEST_KEY_ACTIONS.map((action) => {
        const binding = resolved[action]
        const warnings = [
          ...conflicts
            .filter((pair) => pair.includes(action))
            .map((pair) =>
              t('settings.linkSuggestions.keys.conflict', {
                action: actionName(pair[0] === action ? pair[1] : pair[0]),
              }),
            ),
          ...(isLikelyUnusableOnPlatform(binding, platform)
            ? [t('settings.linkSuggestions.keys.unusableOnMac')]
            : []),
          ...(notice?.action === action ? [notice.text] : []),
        ]
        return (
          <div key={action} className="verbex-link-suggest-key-row">
            <ObsidianSetting
              name={actionName(action)}
              desc={t(`settings.linkSuggestions.keys.${action}.desc`, {
                key: formatLinkSuggestBinding(
                  defaultLinkSuggestKey(action, platform),
                  platform,
                ),
              })}
            >
              <ObsidianButton
                text={
                  recording === action
                    ? t('settings.linkSuggestions.keys.recording')
                    : t('settings.linkSuggestions.keys.change')
                }
                onClick={() =>
                  recording === action
                    ? stopRecording.current?.()
                    : startRecording(action)
                }
              />
              <ObsidianButton
                text={t('settings.linkSuggestions.keys.reset')}
                onClick={() => save(action, null)}
              />
              <ObsidianButton
                text={t('settings.linkSuggestions.keys.clear')}
                onClick={() => save(action, '')}
              />
            </ObsidianSetting>
            <div className="verbex-link-suggest-key-status">
              <kbd className="verbex-link-suggest-key-current">
                {formatLinkSuggestBinding(binding, platform) ||
                  t('settings.linkSuggestions.keys.none')}
              </kbd>
              {warnings.map((text) => (
                <span key={text} className="verbex-link-suggest-key-warning">
                  {text}
                </span>
              ))}
            </div>
          </div>
        )
      })}
    </>
  )
}
