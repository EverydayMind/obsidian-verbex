import { normalizePath } from 'obsidian'

import { L } from '../../i18n/modelText'

export function taskFolderCounts(
  entries: readonly { note: { path: string } }[],
  folder: string | undefined,
  unindexed: number,
  showSingle = false,
) {
  const root = folder ? normalizePath(folder).replace(/^\.\/?|\/$/g, '') : ''
  const counts = new Map<string, number>()
  for (const { note } of entries) {
    const [first, ...below] = note.path
      .slice(root ? root.length + 1 : 0)
      .split('/')
    // The empty name stands for the notes directly in the folder; no folder has it.
    const name = below.length ? first : ''
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  if (counts.size < (showSingle ? 1 : 2)) return ''
  const ordered = [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'),
  )
  const direct = L({ ko: '(바로 아래)', en: '(directly in it)' })
  const groups = ordered
    .slice(0, 20)
    .map(([name, count]) => `${name || direct} ${count}`)
  if (ordered.length > 20) {
    const rest = ordered.slice(20)
    const sum = rest.reduce((total, [, count]) => total + count, 0)
    groups.push(
      L({
        ko: `그 밖 ${rest.length}곳 합계 ${sum}건`,
        en: `${rest.length} other groups, ${sum} tasks`,
      }),
    )
  }
  const summary = groups.join(' · ')
  return unindexed
    ? L({
        ko: `폴더별 건수(색인된 노트): ${summary}`,
        en: `Folder counts (indexed notes): ${summary}`,
      })
    : L({ ko: `폴더별 건수: ${summary}`, en: `Folder counts: ${summary}` })
}
