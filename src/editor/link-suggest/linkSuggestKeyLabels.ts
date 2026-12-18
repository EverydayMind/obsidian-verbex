import { Platform } from 'obsidian'

import { t } from '../../i18n'

import {
  type LinkSuggestPlatform,
  type LinkSuggestStoredKeys,
  formatLinkSuggestBinding,
  formatMoveHint,
  resolveLinkSuggestKeys,
} from './linkSuggestKeys'

export const currentLinkSuggestPlatform = (): LinkSuggestPlatform =>
  Platform.isMacOS ? 'mac' : 'other'

/** Popup footer text built from the keys in effect right now. */
export function linkSuggestFooterHint(
  stored: LinkSuggestStoredKeys,
  platform: LinkSuggestPlatform = currentLinkSuggestPlatform(),
): string {
  const keys = resolveLinkSuggestKeys(stored, platform)
  const move = formatMoveHint(keys.previous, keys.next, platform)
  // Without a key to choose, a key to insert would have nothing selected.
  const insert =
    move && keys.accept
      ? t('linkSuggestions.footer.accept', {
          key: formatLinkSuggestBinding(keys.accept, platform),
        })
      : t('linkSuggestions.footer.click')
  return [
    move && t('linkSuggestions.footer.move', { keys: move }),
    insert,
    t('linkSuggestions.footer.close'),
  ]
    .filter(Boolean)
    .join(' · ')
}
