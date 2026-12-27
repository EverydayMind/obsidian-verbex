import type { App, TFile } from 'obsidian'

import { L } from '../../i18n/modelText'
import { runtimeTimers } from '../../platform/runtime'
import { asVaultPath, isAiPrivatePath } from '../../security/aiPrivatePaths'
import { aiPrivateRefusalOutcome } from '../../security/aiPrivateRefusal'
import { readVaultText } from '../rag/documentSources/textFiles'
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
} from './protocol'

export type ScriptInput = {
  files: ScriptFile[]
  folders: ScriptFolder[]
  /** Folders of which the script gets only a part of the names. */
  cut: { path: string; all: number }[]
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
      return name !== 'parseCsv' || /\.[ct]sv$/i.test(text) ? [text] : []
    },
  )
  return [...new Set([...files, ...literals].map((path) => path.trim()))]
}

const readable = (file: TFile): boolean =>
  (SCRIPT_EXTENSIONS as readonly string[]).includes(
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

/**
 * Reads everything that a call names before its script starts. What is private,
 * hidden or of another type is refused by the same rules as in the read tools.
 */
export async function scriptInput(
  paths: readonly string[],
  ctx: ToolExecutionContext,
  end: number,
): Promise<ScriptInput | ToolResult> {
  const { app } = ctx
  const chosen = new Map<string, { file: TFile; names: string[] }>()
  const folders: { path: string; names: string[]; files: TFile[] }[] = []
  for (const name of paths) {
    const path = asVaultPath(name)
    const file = path ? resolveReadablePathFile(path, ctx) : null
    if (file) {
      if (isAiPrivatePath(file.path))
        return { kind: 'outcome', outcome: aiPrivateRefusalOutcome(file.path) }
      if (!readable(file)) {
        const hint = await sourceReadHint(file.path, ctx)
        return refuse(
          L({
            ko: `${file.path}: 스크립트는 ${SCRIPT_EXTENSIONS.join('·')} 파일만 읽습니다. 이 파일을 읽는 길: ${hint}`,
            en: `${file.path}: scripts read only ${SCRIPT_EXTENSIONS.join(', ')} files. To read this one: ${hint}`,
          }),
        )
      }
      const known = chosen.get(file.path)
      if (known) known.names.push(name)
      else chosen.set(file.path, { file, names: [name] })
    } else if (isFolder(app, path)) {
      const known = folders.find((folder) => folder.path === path)
      if (known) known.names.push(name)
      else folders.push({ path, names: [name], files: filesIn(app, path) })
    } else return { kind: 'error', message: missingReadFile(name) }
  }
  if (chosen.size > SCRIPT_LIMITS.files || folders.length > 5)
    return refuse(
      L({
        ko: `한 번에 파일 ${SCRIPT_LIMITS.files}개, 폴더 5개까지 넘깁니다. 나눠서 부르세요.`,
        en: `A call takes up to ${SCRIPT_LIMITS.files} files and 5 folders. Split the work.`,
      }),
    )
  let bytes = 0
  for (const { file } of chosen.values()) bytes += file.stat?.size ?? 0
  if (bytes > SCRIPT_LIMITS.bytes)
    return refuse(
      L({
        ko: `파일이 모두 ${megabytes(bytes)}MB입니다. 한 번에 ${megabytes(SCRIPT_LIMITS.bytes)}MB까지 읽습니다. 나눠서 부르세요.`,
        en: `The files hold ${megabytes(bytes)} MB; a call reads up to ${megabytes(SCRIPT_LIMITS.bytes)} MB. Split the work.`,
      }),
    )
  // The files of a small folder come with it; of a large one only the names.
  for (const { files } of folders) {
    const more = files.filter((file) => !chosen.has(file.path))
    const size = more.reduce((sum, file) => sum + (file.stat?.size ?? 0), 0)
    if (
      chosen.size + more.length > SCRIPT_LIMITS.files ||
      bytes + size > SCRIPT_LIMITS.bytes
    )
      continue
    bytes += size
    for (const file of more) chosen.set(file.path, { file, names: [] })
  }
  try {
    const files = await inTime(
      Promise.all(
        [...chosen.values()].map(async ({ file, names }) => ({
          path: file.path,
          names,
          text: await readVaultText(app, file),
        })),
      ),
      end,
    )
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
