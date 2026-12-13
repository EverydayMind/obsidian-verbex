import { L } from '../../../i18n/modelText'

import { fixedCopyReceipt } from './fixedCopy'

export function fixedCopyContract(
  copy: Parameters<typeof fixedCopyReceipt>[0],
  template: Parameters<typeof fixedCopyReceipt>[1],
  keys: string[],
) {
  const fixed = fixedCopyReceipt(copy, template)
  return {
    fixed_regions:
      fixed.state === 'planned' && fixed.blocks
        ? [
            {
              position: 'before_content',
              blocks: fixed.blocks,
              meta_slots: fixed.meta_slots,
            },
          ]
        : [],
    ...(fixed.state === 'unavailable' ? { fixed_region_copy: fixed } : {}),
    ...(keys.length
      ? {
          meta_guidance: L({
            ko: `frontmatter에 ${keys.join(', ')}을 새 문서에서 확인한 값으로 더하세요. 모르는 값은 샘플에서 가져오지 말고 키를 뺀 뒤 사용자에게 알리세요. title이 없으면 초안 파일 이름이, 다른 키가 없으면 빈칸이 들어갑니다.`,
            en: `Add ${keys.join(', ')} to the frontmatter with values confirmed for the new document. Do not copy unknown values from the sample; leave the key out and tell the user. Without title the draft file name is used, and other missing keys are left blank.`,
          }),
        }
      : {}),
  }
}
