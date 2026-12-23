import { useEffect, useState } from 'react'

import type { EmbeddingIndexActivity } from '../../core/rag/embeddingIndexActivity'
import { t } from '../../i18n'
import type VerbexPlugin from '../../main'

import { type ApprovalPlugin, IndexApprovalLine } from './IndexApprovalLine'

type IndexingPlugin = ApprovalPlugin & Pick<VerbexPlugin, 'ragEngine'>

function notice(
  { phase, progress }: EmbeddingIndexActivity,
  plugin: IndexingPlugin,
): string {
  if (phase !== 'updating' || !progress || progress.totalFiles < 100) return ''
  const percent =
    progress.totalChunks > 0
      ? Math.floor((progress.completedChunks / progress.totalChunks) * 100)
      : 0
  const ready = plugin.ragEngine?.isSemanticSearchReady() === true
  return (
    t('ui.useChatStreamManager.indexingNotice', { p0: percent }) +
    (ready ? '' : t('ui.useChatStreamManager.indexingKeywordFallback'))
  )
}

/** One line above the input while a large index update runs. */
export default function IndexingNotice({ plugin }: { plugin: IndexingPlugin }) {
  const activity = plugin.embeddingIndexActivity
  const [text, setText] = useState(() => notice(activity.getSnapshot(), plugin))
  useEffect(() => {
    const update = (snapshot: EmbeddingIndexActivity) =>
      setText(notice(snapshot, plugin))
    update(activity.getSnapshot())
    return activity.subscribe(update)
  }, [activity, plugin])
  return text ? (
    <div className="verbex-query-progress" role="status" aria-live="off">
      {text}
    </div>
  ) : (
    <IndexApprovalLine plugin={plugin} />
  )
}
