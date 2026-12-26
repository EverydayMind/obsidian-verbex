import { L } from '../i18n/modelText'

/** A later turn has the receipt alone; without this the file itself was edited and its draft left behind. */
const revisionStep = () =>
  L({
    ko: ' draftPath가 있는 문서의 글을 고쳐 달라는 요청이면 HWPX를 직접 편집하지 말고 draftPath의 초안을 고친 뒤 같은 jobId·draftPath·outputPath로 produce_format_reuse를 다시 부릅니다. 만든 뒤 바뀌지 않은 파일은 그 자리에서 바꿔 쓰고, 그럴 수 없으면 결과가 까닭을 알립니다. 사용자가 열어 둔 한글 문서에서 고치라고 했으면 그 문서를 편집합니다.',
    en: ' When asked to change the text of a document that has a draftPath, do not edit the HWPX itself: correct the draft at draftPath, then call produce_format_reuse again with the same jobId, draftPath and outputPath. A file that has not changed since it was made is replaced in place; when that is not possible, the result says why. When the user wants the change made in the Hangul document that is open, edit that document.',
  })

export function documentJobReceiptHeader(
  receipts: readonly { draftPath?: string }[],
  tools: readonly string[],
): string {
  const revisable =
    tools.includes('produce_format_reuse') &&
    receipts.some(({ draftPath }) => draftPath)
  const header = L({
    ko: '이 대화의 문서 작업 저장 영수증입니다(저장 당시 호스트 기록이며 현재 파일 상태는 재확인이 필요합니다).',
    en: `Document-job save receipts from this conversation (host records at save time; current file state requires checking).`,
  })
  return revisable ? header + revisionStep() : header
}
