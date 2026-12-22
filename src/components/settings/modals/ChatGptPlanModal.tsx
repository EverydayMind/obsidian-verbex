import type { App } from 'obsidian'

import { t } from '../../../i18n'
import { ReactModal } from '../../common/ReactModal'
import {
  ChatGptPlanCard,
  type ChatGptPlanCardProps,
} from '../sections/ChatGptPlanCard'

export class ChatGptPlanModal extends ReactModal<ChatGptPlanCardProps> {
  constructor(app: App, props: ChatGptPlanCardProps) {
    super({
      app,
      Component: ChatGptPlanCard,
      props: { ...props, showTitle: false },
      options: { title: t('ui.chatgptPlan.title') },
    })
  }
}
