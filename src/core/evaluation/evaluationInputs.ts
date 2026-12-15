import type { App } from 'obsidian'

import { isAiPrivatePath } from '../../security/aiPrivatePaths'
import { assertUserVaultPath } from '../../security/vaultPathPolicy'

import type { Input, Job } from './evaluationJob'
import { suggestedGrades } from './scoreRules'

function invalid(reason = 'invalid_input'): never {
  throw new Error(reason)
}
export function newJob(app: App, input: Input): Job {
  const { sheets, candidates, guidance, criteria_source } = input
  if (
    !Array.isArray(sheets) ||
    !sheets.length ||
    !Array.isArray(candidates) ||
    sheets.length !== candidates.length ||
    (guidance !== undefined && typeof guidance !== 'string')
  )
    invalid()
  const stamps = new Map<string, Job['stamps'][number]>()
  function resolve(value: string) {
    if (typeof value !== 'string' || !value.trim()) invalid()
    const path = assertUserVaultPath(app, value)
    const file = app.vault.getFileByPath(path)
    if (!file) invalid('missing')
    if (
      file.path !== path ||
      path.toLowerCase().startsWith('.verbex/') ||
      isAiPrivatePath(file.path)
    )
      invalid('private_or_invalid')
    stamps.set(path, { path, mtime: file.stat.mtime, size: file.stat.size })
    return path
  }
  const names = new Set<string>()
  const people = candidates.map(({ name, sources }) => {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      names.has(name) ||
      !Array.isArray(sources) ||
      !sources.length
    )
      invalid()
    names.add(name)
    return { name, sources: sources.map(resolve) }
  })
  const ordered = people.map(({ name }) => {
    const sheet = sheets.find((s) => s.candidate === name)
    if (!sheet) invalid('unpaired')
    const path = resolve(sheet.path)
    if (!/\.hwpx?$/i.test(path)) invalid('invalid_sheet')
    return { candidate: name, path }
  })
  const criteria =
    criteria_source === undefined ? undefined : resolve(criteria_source)
  return {
    schemaVersion: 1,
    id: [Date.now(), crypto.randomUUID()].join('-'),
    state: 'preparing',
    input: {
      sheets: ordered,
      candidates: people,
      guidance,
      criteria_source: criteria,
    },
    stamps: [...stamps.values()],
    inspections: [],
    sources: [],
    tables: [],
    rules: {
      toolChoice: 'required',
      selections: [],
      grades: structuredClone([...suggestedGrades]),
      human: [],
      places: 1,
      calls: 0,
      minutes: 60,
    },
    results: people.map(() => ({ cells: {} })),
    drafts: [],
    calls: 0,
    elapsed: 0,
  }
}

export function changed(app: App, job: Job) {
  const paths = new Set<string>()
  let privateSource = false
  for (const { path, mtime, size } of job.stamps) {
    const file = app.vault.getFileByPath(path)
    if (isAiPrivatePath(path)) {
      privateSource = true
      paths.add(path)
    }
    if (
      file?.path !== path ||
      file.stat.mtime !== mtime ||
      file.stat.size !== size
    )
      paths.add(path)
  }
  if (!paths.size) return
  const { sheets, candidates, criteria_source } = job.input
  const affected = candidates.flatMap((c, i) =>
    paths.has(sheets[i].path) ||
    c.sources.some((p) => paths.has(p)) ||
    (criteria_source && paths.has(criteria_source))
      ? [i]
      : [],
  )
  return { reason: privateSource ? 'ai_private' : 'input_changed', affected }
}
