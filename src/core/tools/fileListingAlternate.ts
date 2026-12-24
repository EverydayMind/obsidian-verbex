import type { TFile } from 'obsidian'

import { L } from '../../i18n/modelText'

import type { ToolArgs } from './localToolCommon'

export function nameMatches(
  file: TFile,
  name: string | undefined,
  args: ToolArgs,
): boolean {
  if (!name) return true
  const query = name.normalize('NFC').toLowerCase()
  const filename = (file.name ?? file.path.split('/').pop() ?? '')
    .normalize('NFC')
    .toLowerCase()
  return args.name_match === 'contains'
    ? filename.includes(query)
    : filename === query
}

const NAMED = 5

/** An exact name that no file has, although some names contain it: say which, so that an empty list is not read as "nothing there". */
export function partOfNameHint(
  tool: string,
  args: ToolArgs,
  name: string | undefined,
  inScope: () => TFile[],
): string {
  if (tool !== 'list_files' || !name || args.name_match === 'contains')
    return ''
  const files = inScope().filter((file) =>
    nameMatches(file, name, { name_match: 'contains' }),
  )
  if (!files.length) return ''
  const paths = files
    .slice(0, NAMED)
    .map((file) => file.path)
    .join('\n')
  const more = files.length > NAMED
  return (
    '\n' +
    L({
      ko: `이름이 정확히 "${name}"인 파일은 없지만, 이름에 이 말이 든 파일은 ${files.length}개 있습니다${more ? `(앞 ${NAMED}개만 적음, 전부는 name_match=contains)` : ''}:\n${paths}`,
      en: `No file is named exactly "${name}", but ${files.length} file name(s) contain it${more ? ` (first ${NAMED} shown; name_match=contains lists all)` : ''}:\n${paths}`,
    })
  )
}

export function alternateExtensionHint(
  tool: string,
  args: ToolArgs,
  name: string | undefined,
  extension: string | null | undefined,
  list: (extension: string) => TFile[],
): string {
  const ext = extension?.trim().replace(/^\.+/, '').toLowerCase()
  const other = ext === 'hwp' ? 'hwpx' : ext === 'hwpx' ? 'hwp' : undefined
  if (
    tool !== 'list_files' ||
    !other ||
    (name && args.name_match !== 'contains')
  )
    return ''
  const count = list(other).filter((file) =>
    nameMatches(file, name, args),
  ).length
  if (!count) return ''
  return (
    '\n' +
    L({
      ko: `같은 범위에 .${other} 파일 ${count}개가 더 있습니다(extension 없이 또는 "${other}"로 다시 조회).`,
      en: `There are ${count} more .${other} files in the same scope (query again without extension or with "${other}").`,
    })
  )
}
