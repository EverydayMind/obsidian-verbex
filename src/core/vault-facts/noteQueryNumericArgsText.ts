import { L } from '../../i18n/modelText'

export function numericSplitConflict() {
  return L({
    ko: 'numeric_field는 split_by와 함께 쓸 수 없다. group_by 하나로 묶거나 split_by를 빼라.',
    en: 'numeric_field cannot be combined with split_by. Group by one group_by field or drop split_by.',
  })
}

export function nonNumericField(field: string) {
  return L({
    ko: `numeric_field에는 frontmatter 속성 이름이나 file.size·tasks.open·tasks.done·text_count만 쓸 수 있다. ${field}는 수를 담는 필드가 아니다.`,
    en: `numeric_field accepts a frontmatter property name or file.size, tasks.open, tasks.done or text_count. ${field} does not hold numbers.`,
  })
}
