import { useEffect, useState } from 'react'

import { t } from '../../i18n'
import type VerbexPlugin from '../../main'

export type ApprovalPlugin = Pick<
  VerbexPlugin,
  'embeddingIndexActivity' | 'indexApproval'
>

/** Says why semantic search is off while a whole-vault run waits for an answer. */
export function IndexApprovalLine({ plugin }: { plugin: ApprovalPlugin }) {
  const activity = plugin.embeddingIndexActivity
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    const update = () =>
      setWaiting(activity.getSnapshot().holdReason === 'approval')
    update()
    return activity.subscribe(update)
  }, [activity])
  if (!waiting) return null
  return (
    <div className="verbex-query-progress" role="status">
      {t('ui.indexApproval.waiting')}
      <button onClick={() => void plugin.indexApproval.review()}>
        {t('ui.indexApproval.review')}
      </button>
    </div>
  )
}
