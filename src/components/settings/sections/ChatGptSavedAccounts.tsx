import type { ChatGptAccountView } from '../../../core/llm/chatgpt/ChatGptConnection'
import { t } from '../../../i18n'

export function chatGptAccountEmail(account: ChatGptAccountView) {
  return account.email ?? t('ui.chatgptPlan.accountUnknown')
}

export function chatGptAccountLabel(account: ChatGptAccountView) {
  return t('ui.chatgptPlan.savedAccountItem', {
    email: chatGptAccountEmail(account),
    id: account.clientId.slice(-6),
  })
}

export function ChatGptSavedAccounts({
  accounts,
  disabled,
  onSelect,
  onForget,
}: {
  accounts: ChatGptAccountView[]
  disabled: boolean
  onSelect: (account: ChatGptAccountView) => void
  onForget: (account: ChatGptAccountView) => void
}) {
  if (accounts.length < 2 && accounts.every((account) => account.signedIn))
    return null

  return (
    <div>
      <h4>{t('ui.chatgptPlan.savedAccounts')}</h4>
      <ul>
        {accounts.map((account) => (
          <li key={account.clientId}>
            <span
              aria-current={
                account.active && account.signedIn ? 'true' : undefined
              }
            >
              {chatGptAccountLabel(account)}
            </span>
            <div className="verbex-chatgpt-plan-actions">
              {!(account.active && account.signedIn) && (
                <button
                  type="button"
                  data-oai-siwc-button={account.signedIn ? undefined : ''}
                  disabled={disabled}
                  onClick={() => onSelect(account)}
                >
                  {t(
                    account.signedIn
                      ? 'ui.chatgptPlan.useAccount'
                      : 'ui.chatgptPlan.signInAgain',
                  )}
                </button>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => onForget(account)}
              >
                {t('ui.chatgptPlan.forgetAccount')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
