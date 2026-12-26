import { L } from '../../i18n/modelText'

export function budgetToolNote(
  id: string,
  name: string,
  whole: boolean,
  shown: readonly string[],
): string {
  const list =
    shown.slice(0, 8).join(', ') +
    (shown.length > 8
      ? L({
          ko: ` 외 ${shown.length - 8}개`,
          en: ` and ${shown.length - 8} more`,
        })
      : '')
  return L({
    ko: `[호스트 사실: 도구 예산] ${name}(${id})의 ${whole ? '도구는' : '일부 도구는'} 이번 요청의 도구 예산에 들지 못해 실리지 않았다: ${list}. 이 도구들은 이번 요청에서 호출할 수 없다. 사용자는 채팅의 "도구"에서 필요한 도구를 고정할 수 있다.`,
    en: `[Host fact: tool budget] ${whole ? 'Tools' : 'Some tools'} from ${name}(${id}) did not fit this request's tool budget and were omitted: ${list}. They cannot be called in this request. The user can pin required tools in the chat's "Tools" selector.`,
  })
}
