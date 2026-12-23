import { L } from '../../i18n/modelText'

export function batchReadWriteHint(
  exposedToolNames?: readonly string[],
): string {
  if (!exposedToolNames?.includes('write_file')) return ''
  return L({
    ko: '===== 읽기 결과 끝 =====\n이 도구는 읽기만 했습니다. 사용자가 노트나 파일을 만들라고 했으면 이제 write_file을 path와 전체 content로 호출하십시오. 본문을 채팅에 적으면 노트는 생기지 않습니다.',
    en: '===== End of read result =====\nThis tool only read. If the user asked you to create a note or file, call write_file now with the path and the full content. Text written in the chat does not create a note.',
  })
}
