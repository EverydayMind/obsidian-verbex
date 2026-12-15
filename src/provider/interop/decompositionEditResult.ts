import { L } from '../../i18n/modelText'

import type { HostContext } from './editorActions'
import { type JsonObject, nativeToolName } from './protocol'

export const EDITOR = 'hwp-hands'

export function unavailable(reason: string): JsonObject {
  return {
    state: 'unavailable',
    reason,
    manual: L({
      ko: '한글에서 원본 사본을 열어 직접 고치기',
      en: 'Open a copy of the original in Hancom Hangul and edit it manually',
    }),
  }
}

export function copyEditResult(
  host: HostContext,
  facts: JsonObject,
  outputPath?: string,
  samplePath?: string,
): JsonObject {
  const extension = samplePath?.match(/\.hwpx?$/i)?.[0]
  if (!samplePath || !extension || !outputPath || !/\.hwpx?$/i.test(outputPath))
    return unavailable('save_path_unverified')
  const savePath = outputPath.replace(/\.hwpx?$/i, extension)
  try {
    if (host.vaultPath(savePath) !== savePath)
      return unavailable('save_path_unverified')
  } catch {
    return unavailable('save_path_unverified')
  }
  if (host.app.vault.getAbstractFileByPath(savePath))
    return unavailable('save_path_exists')
  return {
    state: 'available',
    tool: nativeToolName(EDITOR, 'create_document'),
    arguments: { path: savePath, template: samplePath },
    savePath,
    ...facts,
    guidance: L({
      ko: '먼저 샘플의 사본을 만들고, 그 사본을 다시 읽어 고칠 곳을 찾으세요. 사본에는 샘플 내용이 그대로 들어 있습니다. 사본 만들기와 편집 뒤 저장은 각각 승인받습니다.',
      en: 'First make a copy of the sample, then read the copy to find what to edit. The copy contains the sample content as-is. Creating the copy and saving after editing require separate approvals.',
    }),
  }
}
