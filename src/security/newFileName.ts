import type { Vault } from 'obsidian'

import { L } from '../i18n/modelText'
import type { ProposedChange } from '../verbex/types'

import { fileNameIssueText } from './newFileNameText'
import { vaultPathParts } from './vaultPathPolicy'

export { newFileNameFailure } from './newFileNameText'

export const RESERVED_FILE_NAME =
  /^(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])(?:\..*)?$/i

export const OS_FILE_NAME_REPLACEMENTS = [
  [/:/g, ' - '],
  [/[/\\]/g, '·'],
  [/\|/g, '·'],
  [/"/g, "'"],
  [/</g, '('],
  [/>/g, ')'],
  [/[?*]/g, ''],
] as const

type Lookup = Vault['getAbstractFileByPath']
type NameReason = 'characters' | 'trailing' | 'reserved'
export type NameIssue = {
  segment: string
  characters: string[]
  reasons: NameReason[]
  suggestion?: string
}

function nameIssue(segment: string): Omit<NameIssue, 'suggestion'> {
  const characters = [...new Set(segment.match(/[:*?"<>|]/g))]
  const reasons: NameReason[] = []
  if (characters.length) reasons.push('characters')
  if (/[. ]$/.test(segment)) reasons.push('trailing')
  if (RESERVED_FILE_NAME.test(segment)) reasons.push('reserved')
  return { segment, characters, reasons }
}

function safeSegment(segment: string): string {
  for (const [pattern, replacement] of OS_FILE_NAME_REPLACEMENTS)
    segment = segment.replace(pattern, replacement)
  segment = segment
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
  return RESERVED_FILE_NAME.test(segment)
    ? segment.replace(/^[^.]+/, '$&_')
    : segment
}

function unusedPath(parts: string[], lookup: Lookup): string {
  const path = parts.join('/')
  if (!lookup(path)) return path
  const name = parts[parts.length - 1]
  const extensionStart = name.lastIndexOf('.')
  const stem = extensionStart > 0 ? name.slice(0, extensionStart) : name
  const extension = extensionStart > 0 ? name.slice(extensionStart) : ''
  const parent = parts.slice(0, -1)
  for (let suffix = 2; ; suffix++) {
    const candidate = [...parent, `${stem}-${suffix}${extension}`].join('/')
    if (!lookup(candidate)) return candidate
  }
}

export function findNewFileNameIssue(
  path: string,
  lookup: Lookup,
): NameIssue | undefined {
  const parts = vaultPathParts(path)
  const normalized = parts.map((part) => part.normalize('NFC'))
  const issues = normalized.map(nameIssue)
  if (!issues.some((issue) => issue.reasons.length)) return
  let firstNew = 0
  while (firstNew < parts.length - 1) {
    const entry = lookup(parts.slice(0, firstNew + 1).join('/'))
    if (!entry || !('children' in entry)) break
    firstNew++
  }
  const issue = issues.slice(firstNew).find((item) => item.reasons.length)
  if (!issue) return
  const updated = normalized.slice(firstNew).map(safeSegment)
  return updated.every(Boolean)
    ? {
        ...issue,
        suggestion: unusedPath(
          [...parts.slice(0, firstNew), ...updated],
          lookup,
        ),
      }
    : issue
}

export function newChangePaths(
  change: ProposedChange,
  lookup: Lookup,
): string[] {
  const paths = new Set<string>()
  const add = (path: string) => paths.add(vaultPathParts(path).join('/'))
  if (
    change.op !== 'delete' &&
    (change.op !== 'modify' || change.before === null)
  )
    add(change.path)
  for (const entry of change.composite?.entries ?? []) {
    if (entry.op !== 'delete') add(entry.path)
  }
  const newPath = change.composite?.params.newPath
  if (typeof newPath === 'string') add(newPath)
  return [...paths].filter((path) => !lookup(path))
}

export function newFileNameRepairFact(issue: NameIssue, path: string): string {
  const segment = `\`${issue.segment}\``
  const destination = `\`${path}\``
  if (issue.characters.length) {
    const characters = issue.characters
      .map((character) => `\`${character}\``)
      .join(', ')
    return L({
      ko: `요청한 파일 이름 ${segment}에는 Windows와 Obsidian이 파일 이름에 쓸 수 없는 글자 ${characters}가 있어 ${destination}로 바꿔 저장했습니다. 답에서 사용자에게 바뀐 이름을 알리세요.`,
      en: `The requested file name ${segment} contains ${characters}, which Windows and Obsidian cannot use in file names, so it was saved as ${destination}. Tell the user about the new name in your answer.`,
    })
  }
  if (issue.reasons.includes('trailing'))
    return L({
      ko: `요청한 파일 이름 ${segment} 끝에 점이나 공백이 있어 ${destination}로 바꿔 저장했습니다. 답에서 사용자에게 바뀐 이름을 알리세요.`,
      en: `The requested file name ${segment} ends with a dot or space, so it was saved as ${destination}. Tell the user about the new name in your answer.`,
    })
  return L({
    ko: `요청한 파일 이름 ${segment}은 Windows 예약 이름이어서 ${destination}로 바꿔 저장했습니다. 답에서 사용자에게 바뀐 이름을 알리세요.`,
    en: `The requested file name ${segment} is a reserved Windows name, so it was saved as ${destination}. Tell the user about the new name in your answer.`,
  })
}

export function repairLocalChangeName(
  change: ProposedChange,
  path: string,
  issue: NameIssue,
): ProposedChange | undefined {
  if (
    !['write_file', 'extract_to_file', 'copy_file', 'combine_files'].includes(
      change.tool,
    ) ||
    path !== change.path ||
    (change.op !== 'create' && change.op !== 'modify') ||
    change.composite ||
    !issue.suggestion
  )
    return
  return {
    ...change,
    id:
      change.id === `${change.tool}:${change.path}`
        ? `${change.tool}:${issue.suggestion}`
        : change.id,
    path: issue.suggestion,
    resultSummary: [
      change.resultSummary,
      newFileNameRepairFact(issue, issue.suggestion),
    ]
      .filter(Boolean)
      .join('\n'),
  }
}

export function assertNewFileNames(
  paths: Iterable<string>,
  lookup: Lookup,
): void {
  for (const path of paths) {
    const issue = findNewFileNameIssue(path, lookup)
    if (issue) throw new Error(fileNameIssueText(issue, false))
  }
}
