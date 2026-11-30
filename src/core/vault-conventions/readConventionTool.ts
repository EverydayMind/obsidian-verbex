import type { App } from 'obsidian'

import { L } from '../../i18n/modelText'
import { estimateTokens } from '../../utils/llm/estimateTokens'
import { tokenCountPlainText } from '../../utils/llm/token'
import type { ToolArgs, ToolResult } from '../tools/localToolCommon'

import type { ConventionsAnalysis } from './conventionsObservations'
import {
  type ConventionFolder,
  type ConventionProperty,
  type VaultConventions,
  conventionsByteLength,
  folderKey,
  propertyKey,
  tagKey,
} from './conventionsSchema'
import {
  code,
  observedHeading,
  registeredFolderLine,
  registeredHeading,
  registeredPropertyLine,
  registeredTagLine,
  registeredValueLine,
  ruleLine,
  skippedObservation,
  unreadableConventions,
} from './conventionsText'
import {
  observedFolderDetails,
  observedPropertyDetails,
  observedSummary,
  observedTagDetails,
} from './conventionToolObservation'
import {
  missingConventionTarget,
  vaultFolderPaths,
} from './conventionToolTargets'
import type { RegisteredConventionsRead } from './VaultConventionsService'

type Filter = 'folder' | 'property' | 'tag'
const filters: Filter[] = ['folder', 'property', 'tag']

function propertyLines(
  prop: ConventionProperty,
  folder?: ConventionFolder,
): string[] {
  const scope = folder
    ? L({
        ko: ` (폴더 ${code(folder.path)})`,
        en: ` (folder ${code(folder.path)})`,
      })
    : ''
  return [
    registeredPropertyLine(prop) + scope,
    ...(prop.values ?? []).map(
      (value) => registeredValueLine(value) + ' · ' + code(prop.key) + scope,
    ),
  ]
}

const folderLines = (folder: ConventionFolder) => [
  registeredFolderLine(folder, folder.aliases),
  ...(folder.properties ?? []).flatMap((prop) => propertyLines(prop, folder)),
]

function registeredSummary(doc: VaultConventions | undefined): string[] {
  return doc
    ? [
        ...doc.folders.flatMap(folderLines),
        ...doc.properties.flatMap((prop) => propertyLines(prop)),
        ...doc.tags.map(registeredTagLine),
        ...doc.rules.map(ruleLine),
      ]
    : []
}

function folderDetails(
  app: App,
  input: string,
  doc: VaultConventions | undefined,
  analysis: ConventionsAnalysis,
) {
  const key = folderKey(input)
  const registered = doc?.folders.find(({ path }) => folderKey(path) === key)
  const observed = analysis.folders.find(({ path }) => path === key)
  const folders =
    registered || observed || app.vault.getFolderByPath?.(key)
      ? undefined
      : vaultFolderPaths(app)
  return {
    registered: registered ? folderLines(registered) : [],
    observed: observed ? observedFolderDetails(observed, analysis) : [],
    error:
      !folders || folders.includes(key)
        ? undefined
        : missingConventionTarget('folder', input, [
            ...(doc?.folders.map(({ path }) => path) ?? []),
            ...analysis.folders.map(({ path }) => path),
            ...folders,
          ]),
  }
}

function propertyDetails(
  input: string,
  doc: VaultConventions | undefined,
  analysis: ConventionsAnalysis,
) {
  const key = propertyKey(input)
  const matches = (prop: { key: string }) => propertyKey(prop.key) === key
  const registered = [
    ...(doc?.properties
      .filter(matches)
      .flatMap((prop) => propertyLines(prop)) ?? []),
    ...(doc?.folders.flatMap((folder) =>
      (folder.properties ?? [])
        .filter(matches)
        .flatMap((prop) => propertyLines(prop, folder)),
    ) ?? []),
  ]
  const observed = analysis.properties.find(matches)
  return {
    registered,
    observed: observed ? observedPropertyDetails(observed) : [],
    error:
      registered.length || observed
        ? undefined
        : missingConventionTarget('property', input, [
            ...(doc?.properties.map((prop) => prop.key) ?? []),
            ...(doc?.folders.flatMap((folder) =>
              (folder.properties ?? []).map((prop) => prop.key),
            ) ?? []),
            ...analysis.properties.map((prop) => prop.key),
          ]),
  }
}

function tagDetails(
  input: string,
  doc: VaultConventions | undefined,
  analysis: ConventionsAnalysis,
) {
  const key = tagKey(input)
  const registered = doc?.tags.find(({ tag }) => tagKey(tag) === key)
  const observed = analysis.tags.find(({ name }) => tagKey(name) === key)
  return {
    registered: registered ? [registeredTagLine(registered)] : [],
    observed: observed ? [observedTagDetails(observed)] : [],
    error:
      registered || observed
        ? undefined
        : missingConventionTarget('tag', input, [
            ...(doc?.tags.map(({ tag }) => tag) ?? []),
            ...analysis.tags.map(({ name }) => name),
          ]),
  }
}

const LIMIT = 4000
const narrowed = (shown: number, total: number) =>
  L({
    ko: `${shown} of ${total}개 항목을 표시했습니다. folder, property 또는 tag 인자로 범위를 좁혀 다시 호출합니다.`,
    en: `Showing ${shown} of ${total} items. Narrow the next call with folder, property or tag.`,
  })

async function bounded(
  notices: string[],
  groups: { heading: string; lines: string[] }[],
  error: boolean,
): Promise<ToolResult> {
  const total = groups.reduce((sum, group) => sum + group.lines.length, 0)
  const footerBudget = estimateTokens('\n' + narrowed(total, total))
  const prefixes = [notices.join('\n')]
  let estimated = estimateTokens(prefixes[0])
  for (const [index, { heading, lines }] of groups.entries()) {
    const nextGroup = groups[index + 1]
    const reserve = nextGroup?.lines.length
      ? estimateTokens(nextGroup.heading + '\n' + nextGroup.lines[0] + '\n\n')
      : 0
    let startsGroup = true
    for (const line of lines) {
      const last = prefixes[prefixes.length - 1]
      const suffix = '\n' + (startsGroup ? heading + '\n' : '') + line
      const nextEstimate = estimated + estimateTokens(suffix)
      if (nextEstimate + footerBudget + reserve > LIMIT) continue
      prefixes.push(last ? last + suffix : suffix.slice(1))
      estimated = nextEstimate
      startsGroup = false
    }
  }
  const format = (shown: number) =>
    shown === total
      ? prefixes[shown]
      : [prefixes[shown], narrowed(shown, total)].filter(Boolean).join('\n')
  // The estimator handles packing. The final check also covers text that
  // tokenizes densely (paths and punctuation-heavy property names).
  const count = (text: string) =>
    tokenCountPlainText(text).catch(() => conventionsByteLength(text))
  let shown = prefixes.length - 1
  if ((await count(format(shown))) > LIMIT) {
    let low = 0
    let high = shown - 1
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if ((await count(format(mid))) <= LIMIT) low = mid
      else high = mid - 1
    }
    shown = low
  }
  const text = format(shown)
  if (error)
    return {
      kind: 'error',
      message: text,
      facts: { completeness: 'empty', errorCode: 'not_found' },
    }
  return {
    kind: 'read',
    text,
    facts: {
      completeness: shown < total ? 'partial' : 'complete',
      returned: shown,
      total,
    },
  }
}

export async function readConventionTool(
  app: App,
  args: ToolArgs,
  file: RegisteredConventionsRead,
  analysis: ConventionsAnalysis,
): Promise<ToolResult> {
  const doc = file.status === 'ok' ? file.doc : undefined
  const notices =
    file.status === 'ok' || file.status === 'missing'
      ? []
      : [unreadableConventions(file.status)]
  const registered: string[] = []
  const observed: string[] = []
  let requested = false
  let error = false
  for (const filter of filters) {
    const raw = args[filter]
    if (raw === undefined) continue
    if (
      typeof raw !== 'string' ||
      !raw.trim() ||
      (filter === 'tag' && !tagKey(raw))
    )
      return {
        kind: 'error',
        message: L({
          ko: `${filter}에 비어 있지 않은 이름을 넣습니다.`,
          en: `Pass a non-empty name in ${filter}.`,
        }),
      }
    requested = true
    const result =
      filter === 'folder'
        ? folderDetails(app, raw, doc, analysis)
        : filter === 'property'
          ? propertyDetails(raw, doc, analysis)
          : tagDetails(raw, doc, analysis)
    registered.push(...result.registered)
    observed.push(...result.observed)
    if (result.error) {
      notices.push(result.error)
      error = true
    }
  }
  if (!requested) {
    registered.push(...registeredSummary(doc))
    observed.push(...observedSummary(analysis))
  }
  if (analysis.skipped) observed.push(skippedObservation())
  if (!observed.length && !error)
    observed.push(
      L({
        ko: '- 해당 범위에서 표시할 관찰 관행이 없습니다.',
        en: '- No observations to display for this scope.',
      }),
    )
  return bounded(
    notices,
    [
      { heading: registeredHeading(), lines: [...new Set(registered)] },
      {
        heading: observedHeading(analysis.noteCount),
        lines: [...new Set(observed)],
      },
    ],
    error,
  )
}
