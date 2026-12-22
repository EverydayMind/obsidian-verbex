import { useEffect, useState } from 'react'

import type { ChatGptAccountView } from '../../../core/llm/chatgpt/ChatGptConnection'
import { ChatGptPlanError } from '../../../core/llm/chatgpt/chatGptErrors'
import { t } from '../../../i18n'
import type VerbexPlugin from '../../../main'
import { manageChatGptUsage } from '../../../settings/chatGptPlanSettings'
import type { LLMProvider } from '../../../types/provider.types'
import { ConfirmModal } from '../../modals/ConfirmModal'
import { AddChatModelModal } from '../modals/AddChatModelModal'
import { openChatGptPlanNotice } from '../modals/ChatGptPlanNotice'

import { ChatGptActiveAccountActions } from './ChatGptActiveAccountActions'
import { saveChatGptProvider, signInToChatGptPlan } from './chatGptPlanActions'
import {
  ChatGptSavedAccounts,
  chatGptAccountEmail,
  chatGptAccountLabel,
} from './ChatGptSavedAccounts'

export type ChatGptPlanCardProps = {
  plugin: VerbexPlugin
  openAdvanced: (provider: LLMProvider) => void
  showTitle?: boolean
}

export function ChatGptPlanCard({
  plugin,
  openAdvanced,
  showTitle = true,
}: ChatGptPlanCardProps) {
  const connection = plugin.chatGptConnection
  const [view, setView] = useState(() => connection.view())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  useEffect(() => {
    const refresh = () => setView(connection.view())
    const unsubscribe = connection.subscribe(refresh)
    refresh()
    return unsubscribe
  }, [connection])

  const active = view.accounts.find(
    (account) => account.active && account.signedIn,
  )
  // Signing in again reuses the registration instead of making another one.
  const lastAccount =
    view.accounts.find((account) => account.active) ??
    (view.accounts.length === 1 ? view.accounts[0] : undefined)
  const busy = pending || view.signingIn

  const run = async (action: () => Promise<void>) => {
    setPending(true)
    setError('')
    setStatus('')
    try {
      await action()
    } catch (failure) {
      setError(
        failure instanceof ChatGptPlanError
          ? failure.message
          : t('ui.chatgptPlan.errors.request_failed'),
      )
    } finally {
      setPending(false)
    }
  }

  const signIn = async (options?: Parameters<typeof connection.signIn>[0]) => {
    const result = await signInToChatGptPlan(plugin, options)
    if (result === 'declined')
      setError(t('ui.chatgptPlan.errors.sign_in_failed'))
  }

  const selectAccount = (account: ChatGptAccountView) =>
    void run(async () => {
      if (account.signedIn && (await connection.useAccount(account.clientId))) {
        await saveChatGptProvider(plugin)
        if (connection.access.current()?.planAllowed)
          openChatGptPlanNotice(plugin)
      } else {
        await signIn({ clientId: account.clientId })
      }
    })

  const forget = (account: ChatGptAccountView) => {
    const remove = () =>
      void run(async () => {
        const { revoked } = await connection.forget(account.clientId)
        if (!revoked) setStatus(t('ui.chatgptPlan.signedOutUnconfirmed'))
      })
    if (!account.signedIn) {
      remove()
      return
    }
    new ConfirmModal(plugin.app, {
      title: t('ui.chatgptPlan.forgetAccount'),
      message: chatGptAccountLabel(account),
      ctaText: t('ui.chatgptPlan.forgetAccount'),
      onConfirm: remove,
    }).open()
  }

  return (
    <section className="verbex-chatgpt-plan-card">
      {showTitle && <h3>{t('ui.chatgptPlan.title')}</h3>}
      {!active && <p>{t('ui.chatgptPlan.intro')}</p>}
      <p>{t('ui.chatgptPlan.privacy')}</p>
      {active && (
        <p>
          {t('ui.chatgptPlan.account', { email: chatGptAccountEmail(active) })}
        </p>
      )}
      <div role="status">
        {view.signingIn
          ? t('ui.chatgptPlan.waiting')
          : active
            ? t(
                active.planAllowed
                  ? 'ui.chatgptPlan.using'
                  : 'ui.chatgptPlan.planNotAllowed',
              )
            : ''}
        {status && <p>{status}</p>}
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="verbex-chatgpt-plan-actions">
        {view.signingIn ? (
          <button type="button" onClick={() => connection.cancelSignIn()}>
            {t('ui.chatgptPlan.cancel')}
          </button>
        ) : active ? (
          <ChatGptActiveAccountActions
            allowed={active.planAllowed}
            disabled={busy}
            addModels={() =>
              void run(async () => {
                const provider = await saveChatGptProvider(plugin)
                new AddChatModelModal(plugin.app, plugin, provider.id).open()
              })
            }
            allowPlan={() =>
              void run(() =>
                signIn({ clientId: active.clientId, allowPlan: true }),
              )
            }
            manageUsage={() => manageChatGptUsage(connection)}
            addAccount={() => void run(() => signIn())}
            signOut={() =>
              void run(async () => {
                const { revoked } = await connection.signOut()
                setStatus(
                  t(
                    revoked
                      ? 'ui.chatgptPlan.signedOut'
                      : 'ui.chatgptPlan.signedOutUnconfirmed',
                  ),
                )
              })
            }
            openAdvanced={() =>
              void run(async () =>
                openAdvanced(await saveChatGptProvider(plugin)),
              )
            }
          />
        ) : (
          <button
            type="button"
            className="mod-cta"
            data-oai-siwc-button
            disabled={busy}
            onClick={() =>
              lastAccount
                ? selectAccount(lastAccount)
                : void run(() => signIn())
            }
          >
            {t('ui.chatgptPlan.signIn')}
          </button>
        )}
        {!view.signingIn && !active && view.accounts.length > 0 && (
          <button
            type="button"
            data-oai-siwc-button
            disabled={busy}
            onClick={() => void run(() => signIn())}
          >
            {t('ui.chatgptPlan.addAccount')}
          </button>
        )}
      </div>
      <ChatGptSavedAccounts
        accounts={view.accounts}
        disabled={busy}
        onForget={forget}
        onSelect={selectAccount}
      />
    </section>
  )
}
