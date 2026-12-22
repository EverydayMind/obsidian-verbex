import { t } from '../../../i18n'

export function ChatGptActiveAccountActions({
  allowed,
  disabled,
  addModels,
  allowPlan,
  manageUsage,
  addAccount,
  signOut,
  openAdvanced,
}: {
  allowed: boolean
  disabled: boolean
  addModels: () => void
  allowPlan: () => void
  manageUsage: () => void
  addAccount: () => void
  signOut: () => void
  openAdvanced: () => void
}) {
  return (
    <>
      {allowed ? (
        <button
          type="button"
          className="mod-cta"
          disabled={disabled}
          onClick={addModels}
        >
          {t('ui.chatgptPlan.addModels')}
        </button>
      ) : (
        <button
          type="button"
          className="mod-cta"
          data-oai-siwc-button
          disabled={disabled}
          onClick={allowPlan}
        >
          {t('ui.chatgptPlan.allowPlan')}
        </button>
      )}
      <button type="button" onClick={manageUsage}>
        {t('ui.chatgptPlan.manageUsage')}
      </button>
      <button
        type="button"
        data-oai-siwc-button
        disabled={disabled}
        onClick={addAccount}
      >
        {t('ui.chatgptPlan.addAccount')}
      </button>
      <button type="button" disabled={disabled} onClick={signOut}>
        {t('ui.chatgptPlan.signOut')}
      </button>
      <button type="button" disabled={disabled} onClick={openAdvanced}>
        {t('ui.chatgptPlan.advanced')}
      </button>
    </>
  )
}
