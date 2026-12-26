import { estimateTokens } from '../../utils/llm/estimateTokens'

import { type BaseLabel, baseLabelLine } from './baseLabels'
import type { ConventionsAnalysis } from './conventionsObservations'
import {
  observationCommon,
  observationFolder,
  observationKind,
  observationProperty,
} from './conventionsObservedLines'
import {
  aliasExample,
  makeRegisteredLines,
  renderRegistered,
} from './conventionsRegisteredLines'
import {
  type ConventionsRelevanceInput,
  selectConventionsRelevance,
} from './conventionsRelevance'
import { type ParseVaultConventionsResult } from './conventionsSchema'
import {
  conventionsIntro,
  observedHeading,
  omittedConventions,
  registeredHeading,
  skippedObservation,
  unreadableConventions,
} from './conventionsText'

export type RegisteredConventions =
  | ParseVaultConventionsResult
  | { status: 'missing' }
  | { status: 'disabled' }
  | { status: 'read_error'; reason: string }
export type ConventionsLayerInput = Omit<
  ConventionsRelevanceInput,
  'registered'
> & {
  registered: RegisteredConventions
  inputBudget: number
  simple?: boolean
  contextOff?: boolean
  enabled?: boolean
  observed?: boolean
  baseLabels?: BaseLabel[]
}
export type ConventionsLayerResult = {
  text: string | null
  omitted: { registered: number; observed: number }
  registeredStatus: RegisteredConventions['status']
}

function makeObservedLines(
  analysis: ConventionsAnalysis | null,
  relevant: ReturnType<typeof selectConventionsRelevance>,
) {
  return {
    common: analysis?.commonProperties.length
      ? observationCommon(analysis.commonProperties)
      : null,
    kind: analysis?.folderKind
      ? observationKind(analysis.folderKind.key, analysis.folderKind.folders)
      : null,
    folders: relevant.observedFolders.map((folder) =>
      observationFolder(folder, analysis?.folderKind?.key),
    ),
    properties: relevant.observedProperties.map(observationProperty),
    skipped: analysis?.skipped ?? false,
  }
}

export function buildConventionsLayer(
  input: ConventionsLayerInput,
): ConventionsLayerResult {
  const status = input.enabled === false ? 'disabled' : input.registered.status
  const doc =
    input.enabled !== false && input.registered.status === 'ok'
      ? input.registered.doc
      : null
  const analysis =
    input.contextOff || input.observed === false
      ? null
      : (input.analysis ?? null)
  const relevant = selectConventionsRelevance({
    ...input,
    registered: doc,
    analysis,
  })
  const reg = makeRegisteredLines(doc, relevant)
  const obs = {
    ...makeObservedLines(analysis, relevant),
    labels: baseLabelLine(
      input.baseLabels ?? [],
      input.request,
      relevant.folders,
    ),
  }
  const omitted = { registered: 0, observed: 0 }
  const budget = Math.min(
    input.simple ? 1200 : 3000,
    Math.floor(input.inputBudget * (input.simple ? 0.05 : 0.12)),
  )
  let errorLine =
    status === 'invalid' ||
    status === 'unknown_version' ||
    status === 'too_large' ||
    status === 'read_error'
      ? unreadableConventions(status)
      : undefined
  const render = () => {
    const registered = renderRegistered(reg)
    const observed = [
      ...(obs.common ? [obs.common] : []),
      ...(obs.kind ? [obs.kind] : []),
      ...obs.folders,
      ...obs.properties,
      ...(obs.labels ? [obs.labels] : []),
      ...(obs.skipped ? [skippedObservation()] : []),
    ]
    const sections: string[] = []
    if (registered.length || observed.length) {
      const example = aliasExample(reg, input.request)
      sections.push(conventionsIntro(example))
    }
    if (registered.length)
      sections.push([registeredHeading(), ...registered].join('\n'))
    if (observed.length)
      sections.push(
        [observedHeading(analysis?.noteCount ?? 0), ...observed].join('\n'),
      )
    const facts = [
      ...(omitted.registered || omitted.observed
        ? [omittedConventions(omitted.registered, omitted.observed)]
        : []),
      ...(errorLine ? [errorLine] : []),
    ]
    if (facts.length) sections.push(facts.join('\n'))
    return sections.join('\n\n')
  }
  let text = render()
  const over = () => estimateTokens(text) > budget
  const drop = (group: keyof typeof omitted, count = 1) => {
    omitted[group] += count
    text = render()
  }

  while (over() && obs.properties.length) {
    obs.properties.pop()
    drop('observed')
  }
  while (over() && obs.folders.length > 1) {
    obs.folders.pop()
    drop('observed')
  }
  if (over() && (obs.kind || obs.common)) {
    const count = Number(Boolean(obs.kind)) + Number(Boolean(obs.common))
    obs.kind = null
    obs.common = null
    drop('observed', count)
  }
  for (const folder of [...reg.folders].reverse()) {
    if (!over()) break
    if (!folder.relevant && folder.aliases?.length) {
      folder.aliases = undefined
      drop('registered')
    }
  }
  if (over() && (reg.otherProperties.length || reg.otherTags.length)) {
    reg.countsOnly = true
    drop('registered', reg.otherProperties.length + reg.otherTags.length)
  }
  const relevantValues = [
    ...reg.folders
      .filter(({ relevant }) => relevant)
      .flatMap(
        ({ entry }) =>
          entry.properties?.flatMap(({ values }) => (values ? [values] : [])) ??
          [],
      ),
    ...reg.properties.map(({ values }) => values),
  ]
  for (const values of relevantValues.reverse()) {
    if (!over()) break
    if (values.length > 8) drop('registered', values.splice(8).length)
  }
  while (over() && reg.rules.length) {
    reg.rules.pop()
    drop('registered')
  }

  while (over() && reg.folders.length && !reg.folders.at(-1)?.relevant) {
    const folder = reg.folders.pop()
    drop('registered', folder?.entry.aliases?.length && !folder.aliases ? 0 : 1)
  }
  if (over() && obs.folders.length) {
    obs.folders.pop()
    drop('observed')
  }

  // Large valid documents and very small budgets can exhaust the preceding reductions.
  if (over() && reg.countsOnly) {
    reg.otherProperties = []
    reg.otherTags = []
    text = render()
  }
  while (over() && reg.tags.length) {
    reg.tags.pop()
    drop('registered')
  }
  while (over() && reg.properties.length) {
    drop('registered', 1 + (reg.properties.pop()?.values.length ?? 0))
  }
  while (over() && reg.folders.length) {
    const folder = reg.folders.pop()
    drop('registered', 1 + (folder?.entry.properties?.length ?? 0))
  }
  if (over() && (obs.labels || obs.skipped)) {
    obs.labels = null
    obs.skipped = false
    drop('observed')
  }
  if (over() && errorLine) {
    errorLine = undefined
    text = render()
  }

  return {
    text: text && !over() ? text : null,
    omitted,
    registeredStatus: status,
  }
}
