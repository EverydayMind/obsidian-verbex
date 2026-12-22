import { Notice } from 'obsidian'

import { t } from '../../../i18n'
import type VerbexPlugin from '../../../main'
import { manageChatGptUsage } from '../../../settings/chatGptPlanSettings'
import { ReactModal } from '../../common/ReactModal'

type NoticeProps = { plugin: VerbexPlugin; onClose: () => void }

const openNotices = new WeakSet<VerbexPlugin>()

function PlanNotice({ plugin, onClose }: NoticeProps) {
  return (
    <>
      <p>{t('ui.chatgptPlan.noticeBody')}</p>
      <div className="modal-button-container">
        <button type="button" className="mod-cta" onClick={onClose}>
          {t('ui.chatgptPlan.noticeConfirm')}
        </button>
        <button
          type="button"
          onClick={() => {
            onClose()
            manageChatGptUsage(plugin.chatGptConnection)
          }}
        >
          {t('ui.chatgptPlan.manageUsage')}
        </button>
      </div>
    </>
  )
}

class ChatGptPlanNotice extends ReactModal<NoticeProps> {
  constructor(private readonly plugin: VerbexPlugin) {
    super({
      app: plugin.app,
      Component: PlanNotice,
      props: { plugin },
      options: { title: t('ui.chatgptPlan.noticeTitle') },
    })
  }

  onClose() {
    super.onClose()
    void this.plugin.chatGptConnection
      .markWelcomed()
      .catch(() => new Notice(t('ui.chatgptPlan.errors.request_failed')))
      .finally(() => openNotices.delete(this.plugin))
  }
}

export function openChatGptPlanNotice(plugin: VerbexPlugin): void {
  if (plugin.chatGptConnection.view().welcomed || openNotices.has(plugin))
    return
  new ChatGptPlanNotice(plugin).open()
  openNotices.add(plugin)
}
