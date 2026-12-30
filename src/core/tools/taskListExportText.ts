import { L } from '../../i18n/modelText'

export const taskExportText = {
  title: () => L({ ko: '# 할 일 목록', en: '# Task list' }),
  condition: (filters: string) =>
    L({ ko: `조건: ${filters}`, en: `Conditions: ${filters}` }),
  count: (total: number) =>
    L({ ko: `${total}건의 할 일.`, en: `${total} tasks.` }),
  time: (time: string) =>
    L({ ko: `내보낸 시각: ${time}`, en: `Export time: ${time}` }),
  table: () =>
    L({
      ko: '| 폴더 | 노트 | 줄 | 할 일 | 마감일 | 날수 |',
      en: '| Folder | Note | Line | Task | Due date | Days |',
    }),
  empty: () =>
    L({
      ko: '조건에 맞는 할 일이 0건입니다.',
      en: '0 tasks match the conditions.',
    }),
  path: () =>
    L({
      ko: 'new_path에는 새 .md 경로를 넣어야 합니다.',
      en: 'new_path must be a new .md path.',
    }),
  exists: (path: string) =>
    L({
      ko: `${path}이(가) 이미 있습니다. 새 경로를 넣으세요.`,
      en: `${path} already exists. Pass a new path.`,
    }),
  internal: () =>
    L({
      ko: '.verbex/ 내부에는 저장할 수 없습니다.',
      en: 'Cannot save inside .verbex/.',
    }),
  sort: () =>
    L({
      ko: 'sort_by는 folder 또는 due여야 합니다.',
      en: 'sort_by must be folder or due.',
    }),
  paged: () =>
    L({
      ko: 'limit, offset, group_by는 내보내기에서 쓸 수 없습니다.',
      en: 'Export does not accept limit, offset or group_by.',
    }),
  rows: (limit: number) =>
    L({
      ko: `${limit}건을 넘겨 저장할 수 없습니다.`,
      en: `Export is limited to ${limit} tasks.`,
    }),
  bytes: (limit: number) =>
    L({
      ko: `${limit}바이트를 넘겨 저장할 수 없습니다.`,
      en: `Export is limited to ${limit} bytes.`,
    }),
  timeLimit: (seconds: number) =>
    L({
      ko: `${seconds}초 안에 목록을 준비하지 못했습니다.`,
      en: `Could not prepare the list within ${seconds} seconds.`,
    }),
}
