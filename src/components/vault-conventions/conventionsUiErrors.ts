import type { ConventionEdit } from '../../core/vault-conventions/conventionsEdit'
import type { EditIssue } from '../../core/vault-conventions/conventionsUiEdits'
import { t } from '../../i18n'

function displayName(edit: ConventionEdit | undefined): string {
  if (!edit) return ''
  switch (edit.kind) {
    case 'folder':
      return `${edit.path}/`
    case 'property':
      return edit.folder ? `${edit.folder}/ ${edit.key}` : edit.key
    case 'tag':
      return `#${edit.tag}`
    case 'rule':
      return edit.text
  }
}

/** Keyed on the schema's fixed English messages; unknown ones get a generic text. */
function localizedMessage(message: string): string {
  const limit = /<=\s*(\d+)/.exec(message)?.[1]
  if (limit !== undefined) {
    return /string/i.test(message)
      ? t('ui.vaultConventions.errTooLong', { max: limit })
      : t('ui.vaultConventions.errTooMany', { max: limit })
  }
  if (/one line without control/i.test(message))
    return t('ui.vaultConventions.errOneLine')
  if (/non-empty value|tag name/i.test(message))
    return t('ui.vaultConventions.errNonEmpty')
  if (/folder path/i.test(message))
    return t('ui.vaultConventions.errFolderPath')
  if (/duplicate/i.test(message)) return t('ui.vaultConventions.errDuplicate')
  if (/^Enter a meaning/i.test(message))
    return t('ui.vaultConventions.errNeedDescription')
  const edits = /at most (\d+) edits/i.exec(message)?.[1]
  if (edits !== undefined)
    return t('ui.vaultConventions.errTooManyEdits', { max: edits })
  return t('ui.vaultConventions.errGeneric')
}

/** Row display name plus a localized reason; raw field paths never reach the UI. */
export function formatEditIssue(issue: EditIssue): string {
  const name = displayName(issue.edit)
  const message = localizedMessage(issue.message)
  return name ? `${name}: ${message}` : message
}
