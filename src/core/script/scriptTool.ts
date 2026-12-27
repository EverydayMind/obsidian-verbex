import { getModelLocale } from '../../i18n/modelLocale'
import { L } from '../../i18n/modelText'
import type {
  ToolArgs,
  ToolExecutionContext,
  ToolResult,
} from '../tools/localToolCommon'

import { SCRIPT_LIMITS, type ScriptReply } from './protocol'
import { runScript } from './runScript'
import { codeOf } from './scriptCall'
import { type ScriptInput, namedPaths, scriptInput } from './scriptFiles'
import { scriptToolReady } from './scriptSwitch'
import {
  errorText,
  noReturnText,
  resultText,
  scriptOffText,
} from './scriptText'

const refuse = (message: string, retryAllowed = true): ToolResult => ({
  kind: 'error',
  message,
  ...(retryAllowed ? {} : { retryAllowed }),
})

function listOf(value: unknown): string[] {
  let list = value
  if (typeof value === 'string' && value.trim().startsWith('['))
    try {
      list = JSON.parse(value) as unknown
    } catch {
      // A path may begin with a bracket.
    }
  return (Array.isArray(list) ? list : [list]).filter(
    (item): item is string => typeof item === 'string' && item.trim() !== '',
  )
}

function resultOf(
  reply: ScriptReply,
  { files, cut }: ScriptInput,
  code: string,
): ToolResult {
  const { error, read } = reply
  const source = { code, files, cut }
  if (error)
    return refuse(errorText(error, reply, source), error.kind !== 'engine')
  if (reply.empty === 'undefined' && !reply.log.length)
    return refuse(noReturnText(reply, source))
  return {
    kind: 'read',
    text: resultText(reply, source),
    // Only files of this call can count as read, whatever the answer names.
    evidencePaths: files
      .map((file) => file.path)
      .filter((path) => read.includes(path)),
  }
}

// One script at a time: each may take 128 MB.
let turn: Promise<unknown> = Promise.resolve()

export function executeRunScript(
  args: ToolArgs,
  ctx: ToolExecutionContext,
  run: typeof runScript = runScript,
): Promise<ToolResult> {
  const mine = turn.then(() => oneScript(args, ctx, run))
  turn = mine.catch(() => undefined)
  return mine
}

async function oneScript(
  args: ToolArgs,
  ctx: ToolExecutionContext,
  run: typeof runScript,
): Promise<ToolResult> {
  if (!scriptToolReady()) return refuse(scriptOffText(), false)
  ctx.signal?.throwIfAborted()
  const code = codeOf(args.code)
  if (!code.trim())
    return refuse(
      L({
        ko: 'code에 실행할 스크립트를 적으세요. 값은 return으로 돌려줍니다.',
        en: 'Write the script into code. Give the value back with return.',
      }),
    )
  if (code.length > SCRIPT_LIMITS.code)
    return refuse(
      L({
        ko: `code가 ${code.length}자입니다. ${SCRIPT_LIMITS.code}자까지 받습니다. 자료를 옮겨 적지 말고 readText로 파일을 읽으세요.`,
        en: `code has ${code.length} characters; up to ${SCRIPT_LIMITS.code} are allowed. Read the files with readText instead of copying data.`,
      }),
    )
  const end = Date.now() + SCRIPT_LIMITS.milliseconds
  const input = await scriptInput(
    namedPaths(code, listOf(args.files)),
    ctx,
    end,
  )
  if ('kind' in input) return input
  const reply = await run(
    {
      code,
      locale: getModelLocale(),
      files: input.files,
      folders: input.folders,
      milliseconds: Math.max(1, end - Date.now()),
    },
    ctx.signal,
  )
  return resultOf(reply, input, code)
}
