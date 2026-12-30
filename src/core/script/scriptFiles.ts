import type { App, TFile } from 'obsidian'

import { L } from '../../i18n/modelText'
import { runtimeTimers } from '../../platform/runtime'
import { asVaultPath, isAiPrivatePath } from '../../security/aiPrivatePaths'
import { aiPrivateRefusalOutcome } from '../../security/aiPrivateRefusal'
import { readVaultText } from '../rag/documentSources/textFiles'
import { PLUGIN_TABLE_EXTENSIONS } from '../tables/pluginTable'
import { visibleVaultFiles } from '../tools/fileListing'
import { missingReadFile } from '../tools/fileLocalToolsText'
import type { ToolExecutionContext, ToolResult } from '../tools/localToolCommon'
import { resolveReadablePathFile } from '../tools/readablePath'
import { sourceReadHint } from '../tools/sourceReadHint'

import {
  SCRIPT_EXTENSIONS,
  SCRIPT_LIMITS,
  type ScriptFile,
  type ScriptFolder,
  TABLE_PATH,
} from './protocol'

/** What the app knows about a file that is not read as text; no worker gets it. */
export type HostFile = {
  /** The path of the file in the Vault, without the picked table. */
  real: string
  /** Named in files of the call. */
  asked: boolean
  /** No plugin has refused its table, so parseCsv(readText(…)) may work. */
  readable: boolean
  notes: string[]
  /** The plugin whose data or words go to the worker. */
  providerId?: string
}

export type ScriptInput = {
  files: ScriptFile[]
  folders: ScriptFolder[]
  /** Folders of which the script gets only a part of the names. */
  cut: { path: string; all: number }[]
  /** By the path in files, for those that are not text files. */
  hosts: Map<string, HostFile>
  /** When the time of the script is over. */
  end: number
}

/** Paths that the script writes out itself count as named in the call. */
const LITERAL =
  /\b(readText|listFiles|parseCsv)\s*\(\s*(?:'([^'\\\r\n]+)'|"([^"\\\r\n]+)"|`([^`\\\r\n$]+)`)\s*\)/g
const STRING_OR_COMMENT =
  /(["'`])(?:\\[\s\S]|(?!\1)[^\\])*\1|(?<!\\)\/\/[^\n]*|\/\*[\s\S]*?\*\//g
/** A call that is only mentioned in a comment reads nothing. */
const withoutComments = (code: string) =>
  code.replace(STRING_OR_COMMENT, (text) => (text.startsWith('/') ? ' ' : text))

export function namedPaths(code: string, files: readonly string[]): string[] {
  const literals = [...withoutComments(code).matchAll(LITERAL)].flatMap(
    ([, name, one, two, three]) => {
      const text = one ?? two ?? three
      // parseCsv takes a text as well as a path.
      return name !== 'parseCsv' || TABLE_PATH.test(text) ? [text] : []
    },
  )
  return [...new Set([...files, ...literals].map((path) => path.trim()))]
}

const readable = (file: TFile): boolean =>
  (SCRIPT_EXTENSIONS as readonly string[]).includes(
    file.extension.toLowerCase(),
  )

const hasTables = (file: TFile): boolean =>
  (PLUGIN_TABLE_EXTENSIONS as readonly string[]).includes(
    file.extension.toLowerCase(),
  )

/** Files that a script may see. Private ones are not even counted. */
function filesIn(app: App, folder: string): TFile[] {
  return visibleVaultFiles(app)
    .filter(
      (file) =>
        (!folder || file.path.startsWith(`${folder}/`)) &&
        readable(file) &&
        !isAiPrivatePath(file.path),
    )
    .sort((a, b) => a.path.localeCompare(b.path))
}

function isFolder(app: App, path: string): boolean {
  if (!path) return true
  return visibleVaultFiles(app).some((file) => file.path.startsWith(`${path}/`))
}

class TooLate extends Error {}
/** Reading counts towards the time of the script and may never come to an end. */
function inTime<T>(work: Promise<T>, end: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = runtimeTimers.setTimeout(
      () => reject(new TooLate()),
      Math.max(0, end - Date.now()),
    )
    void work
      .then(resolve, reject)
      .finally(() => runtimeTimers.clearTimeout(timer))
  })
}

const refuse = (message: string): ToolResult => ({ kind: 'error', message })
const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)

const tooLarge = (bytes: number) =>
  refuse(
    L({
      ko: `파일이 모두 ${megabytes(bytes)}MB입니다. 한 번에 ${megabytes(SCRIPT_LIMITS.bytes)}MB까지 읽습니다. 나눠서 부르세요.`,
      en: `The files hold ${megabytes(bytes)} MB; a call reads up to ${megabytes(SCRIPT_LIMITS.bytes)} MB. Split the work.`,
    }),
  )
const privateFile = (path: string): ToolResult => ({
  kind: 'outcome',
  outcome: aiPrivateRefusalOutcome(path),
})

type Chosen = {
  file: TFile
  pick?: string
  names: string[]
  asked: boolean
  inCode: boolean
}
/** A file as it goes to the script; `source` is still to be read as text. */
type Handed = Omit<ScriptFile, 'text'> & { text?: string; source?: TFile }

/**
 * Reads everything that a call names before its script starts. What is private
 * or missing refuses the call by the same rules as in the read tools. A file
 * that cannot be handed over goes along with the reason, which stops the script
 * only if it reads that file.
 */
export async function scriptInput(
  asked: readonly string[],
  code: string,
  ctx: ToolExecutionContext,
): Promise<ScriptInput | ToolResult> {
  const { app } = ctx
  const inFiles = new Set(asked.map((name) => name.trim()))
  const literals = new Set(namedPaths(code, []))
  const chosen = new Map<string, Chosen>()
  const folders: { path: string; names: string[]; files: TFile[] }[] = []
  for (const name of namedPaths(code, asked)) {
    const path = asVaultPath(name)
    let file = path ? resolveReadablePathFile(path, ctx) : null
    let pick: string | undefined
    if (!file && isFolder(app, path)) {
      const known = folders.find((folder) => folder.path === path)
      if (known) known.names.push(name)
      else folders.push({ path, names: [name], files: filesIn(app, path) })
      continue
    }
    // `#` picks a table, unless a file has this very name; the names of files
    // and of sheets can hold another one.
    for (let at = path.lastIndexOf('#'); !file && at > 0; ) {
      file = resolveReadablePathFile(path.slice(0, at), ctx)
      pick = path.slice(at + 1).trim() || undefined
      at = path.lastIndexOf('#', at - 1)
    }
    if (!file) return refuse(missingReadFile(name))
    if (isAiPrivatePath(file.path)) return privateFile(file.path)
    const key = JSON.stringify([file.path, pick])
    const entry = chosen.get(key) ?? {
      file,
      pick,
      names: [],
      asked: false,
      inCode: false,
    }
    entry.names.push(name)
    entry.asked ||= inFiles.has(name)
    entry.inCode ||= literals.has(name)
    chosen.set(key, entry)
  }
  // A workbook named in files beside one of its sheets is not read as a whole.
  for (const [key, { file, pick, inCode }] of chosen)
    if (
      !pick &&
      !inCode &&
      hasTables(file) &&
      [...chosen.values()].some((other) => other.file === file && other.pick)
    )
      chosen.delete(key)
  if (chosen.size > SCRIPT_LIMITS.files || folders.length > 5)
    return refuse(
      L({
        ko: `한 번에 파일 ${SCRIPT_LIMITS.files}개, 폴더 5개까지 넘깁니다. 나눠서 부르세요.`,
        en: `A call takes up to ${SCRIPT_LIMITS.files} files and 5 folders. Split the work.`,
      }),
    )
  let bytes = 0
  for (const { file, pick } of chosen.values())
    if (!pick && readable(file)) bytes += file.stat?.size ?? 0
  if (bytes > SCRIPT_LIMITS.bytes) return tooLarge(bytes)

  // The tables of plugins come first; they have a time of their own.
  const reads = /\b(?:readText|parseCsv)\b/.test(withoutComments(code))
  const until = Date.now() + SCRIPT_LIMITS.tableMilliseconds
  const handed = new Map<string, Handed>()
  const hosts = new Map<string, HostFile>()
  for (const { file, pick, names, asked } of chosen.values()) {
    const path = pick ? `${file.path}#${pick}` : file.path
    if (!pick && readable(file)) {
      handed.set(path, { path, names, source: file })
      continue
    }
    const host: HostFile = {
      real: file.path,
      asked,
      readable: hasTables(file),
      notes: [],
    }
    let shown = path
    let text = ''
    let problem: string | undefined
    if (!hasTables(file)) {
      host.readable = false
      problem = readable(file)
        ? L({
            ko: `${path}: #은 표를 고를 때만 씁니다. 이 파일은 # 없이 ${file.path}로 읽으세요.`,
            en: `${path}: # only picks a table. Read this file as ${file.path}, without #.`,
          })
        : await unreadType(file.path, reads, ctx)
    } else if (!reads)
      problem = L({
        ko: `${path}: 이 파일의 표를 읽지 않았습니다. parseCsv(readText("${path}"))처럼 적어 다시 부르세요.`,
        en: `${path}: the table of this file was not read. Call again with parseCsv(readText("${path}")).`,
      })
    else if (!ctx.readPluginTable) {
      host.readable = false
      const hint = await sourceReadHint(file.path, ctx)
      problem = L({
        ko: `${path}: 이 파일의 표를 읽는 기능을 지금 쓸 수 없습니다. 이 파일을 읽는 길: ${hint}`,
        en: `${path}: the tables of this file cannot be read now. To read this one: ${hint}`,
      })
    } else {
      ctx.signal?.throwIfAborted()
      const table = await ctx.readPluginTable(file.path, pick, {
        signal: ctx.signal,
        until,
      })
      host.providerId = table.providerId
      if (table.kind === 'problem') {
        host.readable = false
        problem = `${path}: ${table.reason}`
      } else {
        text = table.csv
        host.notes = table.notes
        bytes += new TextEncoder().encode(text).byteLength
        if (bytes > SCRIPT_LIMITS.bytes) return tooLarge(bytes)
        if (!pick && table.pick) shown = `${file.path}#${table.pick}`
      }
    }
    // The only table of a file may also have been asked for by its number.
    const known = handed.get(shown)
    if (known) {
      known.names.push(...names)
      const same = hosts.get(shown)
      if (same) same.asked ||= asked
      continue
    }
    handed.set(shown, {
      path: shown,
      names,
      text,
      ...(problem === undefined ? {} : { problem }),
    })
    hosts.set(shown, host)
  }
  // The files of a small folder come with it; of a large one only the names.
  for (const { files } of folders) {
    const more = files.filter((file) => !handed.has(file.path))
    const size = more.reduce((sum, file) => sum + (file.stat?.size ?? 0), 0)
    if (
      handed.size + more.length > SCRIPT_LIMITS.files ||
      bytes + size > SCRIPT_LIMITS.bytes
    )
      continue
    bytes += size
    for (const file of more)
      handed.set(file.path, { path: file.path, names: [], source: file })
  }
  const end = Date.now() + SCRIPT_LIMITS.milliseconds
  try {
    const texts = await inTime(
      Promise.all(
        [...handed.values()].map(async ({ source, text, ...rest }) => ({
          ...rest,
          text: source ? await readVaultText(app, source) : (text ?? ''),
        })),
      ),
      end,
    )
    // Reading takes a while, and a file may have been made private meanwhile.
    const real = (file: ScriptFile) => hosts.get(file.path)?.real ?? file.path
    // One that only came with its folder is left out without a word.
    const files = texts.filter(
      (file) => file.names.length || !isAiPrivatePath(real(file)),
    )
    const hidden = files.map(real).find(isAiPrivatePath)
    if (hidden) return privateFile(hidden)
    for (const folder of folders)
      folder.files = folder.files.filter((file) => !isAiPrivatePath(file.path))
    return {
      files,
      folders: folders.map(({ path, names, files: all }) => ({
        path,
        names,
        files: all.slice(0, SCRIPT_LIMITS.listed).map((file) => file.path),
      })),
      cut: folders
        .filter(({ files: all }) => all.length > SCRIPT_LIMITS.listed)
        .map(({ path, files: all }) => ({ path, all: all.length })),
      hosts,
      end,
    }
  } catch (error) {
    if (!(error instanceof TooLate)) throw error
    return refuse(
      L({
        ko: `파일을 ${SCRIPT_LIMITS.milliseconds / 1000}초 안에 다 읽지 못해 스크립트를 돌리지 않았습니다.`,
        en: `Reading the files took more than ${SCRIPT_LIMITS.milliseconds / 1000} seconds, so the script did not run.`,
      }),
    )
  }
}

/** A format that no script reads; the way to it matters only if it is read. */
async function unreadType(
  path: string,
  reads: boolean,
  ctx: ToolExecutionContext,
): Promise<string> {
  const hint = reads ? await sourceReadHint(path, ctx) : '-'
  return L({
    ko: `${path}: 스크립트는 ${SCRIPT_EXTENSIONS.join('·')} 파일과 ${PLUGIN_TABLE_EXTENSIONS.join('·')} 파일의 표만 읽습니다. 이 파일을 읽는 길: ${hint}`,
    en: `${path}: scripts read only ${SCRIPT_EXTENSIONS.join(', ')} files and the tables of ${PLUGIN_TABLE_EXTENSIONS.join(', ')} files. To read this one: ${hint}`,
  })
}
