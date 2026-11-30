import { type App, TFolder } from 'obsidian'

import { L } from '../../i18n/modelText'
import { assertUserVaultPath } from '../../security/vaultPathPolicy'

import { cleanObservation } from './conventionsObservations'
import { compareConventionNames } from './conventionsSchema'
import { code } from './conventionsText'

export function vaultFolderPaths(app: App): string[] {
  return (app.vault.getAllLoadedFiles?.() ?? []).flatMap((file) => {
    if (
      !(file instanceof TFolder) ||
      file.path.split('/').some((part) => part.startsWith('.'))
    )
      return []
    try {
      return [assertUserVaultPath(app, file.path)]
    } catch {
      return []
    }
  })
}

export function missingConventionTarget(
  kind: 'folder' | 'property' | 'tag',
  target: string,
  names: readonly string[],
): string {
  const lookup = target.toLowerCase()
  const words = lookup.split(/[^\p{L}\p{N}_-]+/u).filter(Boolean)
  const candidates = [...new Set(names)]
    .flatMap((name) => {
      const key = name.toLowerCase()
      const label = cleanObservation(name)
      const score =
        key.includes(lookup) || lookup.includes(key)
          ? words.length + 1
          : words.filter((word) => key.includes(word)).length
      return label && score ? [{ name: label, score }] : []
    })
    .sort((a, b) => b.score - a.score || compareConventionNames(a.name, b.name))
    .slice(0, 5)
    .map(({ name }) => code(name))
    .join(', ')
  const label = code(cleanObservation(target) ?? kind)
  const missing = L({
    ko: `${kind === 'folder' ? '폴더' : kind === 'property' ? '속성' : '태그'} ${label}을(를) 찾지 못했습니다.`,
    en: `Could not find ${kind} ${label}.`,
  })
  return candidates
    ? missing +
        L({
          ko: ` 이름이 겹치는 후보는 ${candidates}입니다.`,
          en: ` Candidates with overlapping names: ${candidates}.`,
        })
    : missing +
        L({ ko: ' 이름이 겹치는 후보가 없습니다.', en: ' No names overlap.' })
}
