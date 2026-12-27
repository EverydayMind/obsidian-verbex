import { useMemo } from 'react'

import { codeOfCall } from '../../core/script/scriptCall'
import { t } from '../../i18n'
import {
  ToolCallRequest,
  ToolCallResponse,
  ToolCallResponseStatus,
} from '../../types/tool-call.types'

import { ObsidianCodeBlock } from './ObsidianMarkdown'

/** The program with line breaks, to be read and copied, and what it gave back. */
export function ScriptCallDetail({
  request,
  response,
}: {
  request: ToolCallRequest
  response: ToolCallResponse
}) {
  const code = useMemo(() => codeOfCall(request.arguments), [request.arguments])
  if (!code) return null
  return (
    <>
      <div className="verbex-toolcall-content-section">
        <div>{t('ui.ToolMessage.script')}</div>
        <ObsidianCodeBlock language="js" content={code} />
      </div>
      {response.status === ToolCallResponseStatus.Success && (
        <div className="verbex-toolcall-content-section">
          <div>{t('ui.ToolMessage.result')}</div>
          <ObsidianCodeBlock content={response.data.text} />
        </div>
      )}
      {response.status === ToolCallResponseStatus.Error && (
        <div className="verbex-toolcall-content-section">
          <div>{t('ui.ToolMessage.error')}</div>
          <ObsidianCodeBlock content={response.error} />
        </div>
      )}
    </>
  )
}
