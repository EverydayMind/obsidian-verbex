import type {
  QuickJSContext,
  QuickJSHandle,
  QuickJSWASMModule,
} from 'quickjs-emscripten-core'

import type { Finished } from './prelude'
import {
  type Arithmetic,
  SCRIPT_LIMITS,
  type ScriptError,
  type ScriptFile,
  type ScriptLocale,
  type ScriptReply,
  type ScriptRequest,
  type TableFact,
  emptyReply,
  fileOfTable,
} from './protocol'
import { type FittedCode, fitCode } from './scriptCode'
import { readTable } from './tables'

/**
 * Small enough that the engine ends an endless recursion itself. With more, the
 * stack of the worker is full first and the engine cannot go on.
 */
const STACK_BYTES = 160 * 1024
const SCRIPT_NAME = 'script.js'

const clean = (path: string) =>
  path
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.?\/)+|\/+$/g, '')
    .normalize('NFC')

/** By the path or the way the call wrote it, or by the end of just one path. */
function find<T extends { path: string; names: string[] }>(
  list: T[],
  name: string,
): T | undefined {
  const wanted = clean(name)
  const same = list.find(
    ({ path, names }) => path === wanted || names.map(clean).includes(wanted),
  )
  if (same || !wanted) return same
  const ends = list.filter(({ path }) => path.endsWith(`/${wanted}`))
  return ends.length === 1 ? ends[0] : undefined
}

/**
 * Like find. A path without `#` also gives the only table that was handed over
 * of that file; a list means that the script has to say which one.
 */
function findFile(
  files: ScriptFile[],
  name: string,
): ScriptFile | ScriptFile[] | undefined {
  const wanted = clean(name)
  const exact = files.find(
    ({ path, names }) => path === wanted || names.map(clean).includes(wanted),
  )
  if (exact || !wanted) return exact
  if (wanted.includes('#')) return find(files, name)
  let same = files.filter(({ path, names }) =>
    [path, ...names.map(clean)].map(fileOfTable).includes(wanted),
  )
  if (!same.length)
    same = files.filter(({ path }) => fileOfTable(path).endsWith(`/${wanted}`))
  if (same.length === 1) return same[0]
  return same.some(({ path }) => fileOfTable(path) !== path) ? same : undefined
}

const once = (list: string[], item: string) => {
  if (!list.includes(item)) list.push(item)
}
const some = (list: string[], most: number) =>
  list.slice(0, most).join(', ') + (list.length > most ? ', …' : '')

/** The only ways out of the sandbox: text that was handed over with the call. */
function hostOf(request: ScriptRequest, reply: ScriptReply) {
  const { files, folders, code } = request
  const L = (pair: Record<ScriptLocale, string>) => pair[request.locale]
  // Kept here too, because a script may catch the error and go on.
  const cannot = (path: string, reason: string, handed = false): never => {
    const unread = { path: path.slice(0, 1000), reason: reason.slice(0, 4000) }
    if (
      // A loop over names that do not exist must not crowd out a file of the call.
      (handed || reply.unread.length < SCRIPT_LIMITS.files) &&
      !reply.unread.some((known) => known.path === unread.path)
    )
      reply.unread.push(unread)
    throw new Error(reason)
  }
  return {
    read(path: string): string {
      const file = findFile(files, path)
      if (Array.isArray(file)) {
        const tables = some(
          file.map((item) => item.path),
          10,
        )
        return cannot(
          path,
          L({
            ko: `readText('${path}'): 이 파일에서 표를 둘 이상 넘겼습니다. 어느 표인지 경로에 적으세요: ${tables}`,
            en: `readText('${path}'): more than one table of this file was handed over. Say which one in the path: ${tables}`,
          }),
        )
      }
      if (file) {
        if (file.problem !== undefined)
          return cannot(file.path, file.problem, true)
        once(reply.read, file.path)
        return file.text
      }
      const names = folders.flatMap((folder) => folder.files)
      const known = names.find((name) => name === clean(path))
      const handed = some(
        files.map((item) => item.path),
        10,
      )
      return cannot(
        path,
        known
          ? L({
              ko: `readText('${path}'): 폴더에 파일이 ${SCRIPT_LIMITS.files}개보다 많아 이름만 넘겨졌습니다. 읽을 파일을 files에 적어 다시 부르세요(한 번에 ${SCRIPT_LIMITS.files}개까지).`,
              en: `readText('${path}'): the folder has more than ${SCRIPT_LIMITS.files} files, so only their names were handed over. Name the files to read in files and call again (up to ${SCRIPT_LIMITS.files}).`,
            })
          : L({
              ko: `readText('${path}'): 이 호출에 넘겨지지 않은 파일입니다. 경로를 files에 적어 다시 부르세요. 넘겨진 파일: ${handed || '없음'}`,
              en: `readText('${path}'): this file was not handed to the call. Name its path in files and call again. Files handed over: ${handed || 'none'}`,
            }),
      )
    },
    list(name: string): string {
      const wanted = clean(name)
      const folder =
        find(folders, name) ??
        (wanted || folders.length !== 1 ? undefined : folders[0])
      if (folder) {
        once(reply.listed, folder.path)
        return JSON.stringify(folder.files)
      }
      const above = folders.find(({ path }) => wanted.startsWith(`${path}/`))
      const inside = above?.files.filter((path) =>
        path.startsWith(`${wanted}/`),
      )
      if (above && inside?.length) {
        once(reply.listed, above.path)
        return JSON.stringify(inside)
      }
      const handed = some(
        folders.map((item) => item.path || '/'),
        10,
      )
      throw new Error(
        L({
          ko: `listFiles('${name}'): 이 호출에 넘겨지지 않은 폴더입니다. 폴더 경로를 files에 적어 다시 부르세요. 넘겨진 폴더: ${handed || '없음'}`,
          en: `listFiles('${name}'): this folder was not handed to the call. Name its path in files and call again. Folders handed over: ${handed || 'none'}`,
        }),
      )
    },
    table(text: string): string {
      const same = files.filter(
        (file) => file.problem === undefined && file.text === text,
      )
      const path = (
        same.find((file) => reply.read.includes(file.path)) ?? same[0]
      )?.path
      const table = readTable(text, code, path)
      if ('tooLarge' in table) {
        const { columns, rows } = table.tooLarge
        throw new Error(
          L({
            ko: `parseCsv: 표가 너무 큽니다(열 ${columns}개, 행 ${rows}개). readText로 읽어 필요한 줄만 나눠 쓰세요.`,
            en: `parseCsv: the table is too large (${columns} columns, ${rows} rows). Read it with readText and split only the lines that are needed.`,
          }),
        )
      }
      const { headers, rows, fact } = table
      const again = reply.tables.some(
        (known) =>
          known.path === path &&
          known.rows === fact.rows &&
          known.headers.join('\n') === fact.headers.join('\n'),
      )
      if (!again && reply.tables.length < SCRIPT_LIMITS.files)
        reply.tables.push(fact)
      return JSON.stringify({ headers, rows })
    },
    miss(column: string): string {
      if (reply.missing.length < 5) reply.missing.push(column.slice(0, 100))
      return ''
    },
    log(line: string): string {
      if (reply.log.length < SCRIPT_LIMITS.logLines)
        reply.log.push(line.slice(0, SCRIPT_LIMITS.logLine))
      else reply.logDropped++
      return ''
    },
  }
}

function arithmeticOf(
  { decimal, fraction, noisy, converted, rounded }: Finished['arithmetic'],
  tables: TableFact[],
): Arithmetic {
  const binary = noisy.length > 0 || converted > 0 || rounded.length > 0
  const fractions = fraction || tables.some((table) => table.fractions)
  const plain = binary || fractions ? 'binary' : 'none'
  const state = decimal ? (binary ? 'mixed' : 'decimal') : plain
  return { state, noisy, converted, rounded }
}

type Phase = 'compile' | 'run' | 'write'

function errorOf(
  thrown: unknown,
  code: string,
  phase: Phase,
  hidden: FittedCode['hidden'],
): ScriptError {
  const parts = (typeof thrown === 'object' && thrown ? thrown : {}) as Partial<
    Record<'name' | 'message' | 'stack', unknown>
  >
  const text = (value: unknown, instead: string) =>
    typeof value === 'string' ? value : instead
  const name = text(parts.name, 'Error').slice(0, 100)
  const message = text(
    parts.message,
    typeof thrown === 'string' ? thrown : (JSON.stringify(thrown) ?? ''),
  ).slice(0, 1000)
  const inner = name === 'InternalError'
  const kind =
    inner && message === 'interrupted'
      ? 'time'
      : inner && message.includes('memory')
        ? 'memory'
        : (inner || name === 'RangeError') && message.includes('stack')
          ? 'stack'
          : phase === 'compile'
            ? 'syntax'
            : phase === 'write'
              ? 'unwritable'
              : 'runtime'
  const place = new RegExp(`${SCRIPT_NAME}:(\\d+)`).exec(text(parts.stack, ''))
  if (!place) return { kind, name, message }
  const line = Number(place[1])
  const source = code.split('\n')[line - 1]?.trim().slice(0, 160)
  const hides = hidden.find((call) =>
    message.includes('not a function')
      ? call.line === line
      : message.replace(/'/g, '') === `${call.name} is not initialized`,
  )?.name
  return {
    kind,
    name,
    message,
    line,
    ...(source ? { source } : {}),
    ...(hides ? { hides } : {}),
  }
}

/** The engine itself gave up: nothing in it can be asked any more. */
function brokenEngine(error: unknown): ScriptError {
  const message = error instanceof Error ? error.message : String(error)
  const kind = /stack/i.test(message)
    ? 'stack'
    : /memory|OOM|out of bounds/i.test(message)
      ? 'memory'
      : 'engine'
  return { kind, name: 'Error', message: message.slice(0, 300) }
}

function connect(
  vm: QuickJSContext,
  host: ReturnType<typeof hostOf>,
  locale: string,
): QuickJSHandle {
  const handle = vm.newObject()
  for (const [name, act] of Object.entries(host))
    vm.setProp(
      handle,
      name,
      vm.newFunction(name, (argument) => {
        try {
          return vm.newString(act(vm.getString(argument)))
        } catch (error) {
          return { error: vm.newError((error as Error).message) }
        }
      }),
    )
  vm.setProp(handle, 'locale', vm.newString(locale))
  return handle
}

/**
 * Runs one script. The caller throws the engine away afterwards, so nothing is
 * freed here and no script sees what another one left.
 */
export function runInEngine(
  request: ScriptRequest,
  engine: QuickJSWASMModule,
  prelude: string,
): ScriptReply {
  const { code, locale, milliseconds } = request
  const end = Date.now() + milliseconds
  const reply = emptyReply()
  try {
    const runtime = engine.newRuntime()
    runtime.setMemoryLimit(SCRIPT_LIMITS.memory)
    runtime.setMaxStackSize(STACK_BYTES)
    // Once over, always over: inside a promise the engine may lose the
    // interruption and report whatever failed after it.
    let over = false
    runtime.setInterruptHandler(() => (over ||= Date.now() > end))
    const vm = runtime.newContext()
    const fail = (thrown: QuickJSHandle, phase: Phase) => {
      reply.error = errorOf(vm.dump(thrown), code, phase, hidden)
      if (over) reply.error.kind = 'time'
      return reply
    }

    const { code: fitted, hidden } = fitCode(code)
    vm.setProp(vm.global, '__host', connect(vm, hostOf(request, reply), locale))
    const ready = vm.evalCode(prelude, 'prelude.js')
    if (ready.error) return fail(ready.error, 'run')
    const finish = vm.getProp(vm.global, '__finish')
    vm.setProp(vm.global, '__finish', vm.undefined)

    // On one line with the wrapper, so that line numbers are those of the script.
    const started = vm.evalCode(`(async () => { ${fitted}\n})()`, SCRIPT_NAME)
    if (started.error) return fail(started.error, 'compile')
    const jobs = runtime.executePendingJobs()
    if (jobs.error) return fail(jobs.error, 'run')
    const state = vm.getPromiseState(started.value)
    if (state.type === 'rejected') return fail(state.error, 'run')
    const without = (kind: ScriptError['kind']) => {
      reply.error = { kind, name: 'Error', message: '' }
      return reply
    }
    if (state.type === 'pending')
      return without(over || Date.now() > end ? 'time' : 'pending')
    const written = vm.callFunction(finish, vm.undefined, state.value)
    if (written.error) return fail(written.error, 'write')
    if (over) return without('time')
    const finished = JSON.parse(vm.getString(written.value)) as Finished
    return {
      ...reply,
      value: finished.value.slice(0, SCRIPT_LIMITS.result),
      length: finished.value.length,
      stopped: finished.stopped,
      joins: finished.joins,
      matched: finished.matched,
      skipped: finished.skipped,
      zeroUnit: finished.zeroUnit,
      arithmetic: arithmeticOf(finished.arithmetic, reply.tables),
      invalid: finished.invalid,
      empty: finished.empty,
    }
  } catch (error) {
    reply.error = brokenEngine(error)
    return reply
  }
}
