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
import { type ScriptInput, scriptInput } from './scriptFiles'
import { RUN_SCRIPT, scriptToolReady } from './scriptSwitch'
import {
  errorText,
  noReturnText,
  resultText,
  scriptOffText,
} from './scriptText'

const refuse = (
  message: string,
  retryAllowed = true,
): Extract<ToolResult, { kind: 'error' }> => ({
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

/**
 * Where the answer comes from, once the data or the words of a plugin went to
 * the script: whatever it returns, logs or throws may carry them.
 */
function disclosureOf(
  { files, hosts }: ScriptInput,
  real: (path: string) => string,
) {
  const sources = new Set(
    [...hosts.values()].flatMap(({ providerId }) => providerId ?? []),
  )
  return sources.size
    ? {
        disclosure: {
          connectorId: RUN_SCRIPT,
          sourceConnectorIds: [...sources],
          canonicalVaultPaths: [
            ...new Set(files.map(({ path }) => real(path))),
          ],
          unattributedFiles: 0,
        },
      }
    : {}
}

function resultOf(
  reply: ScriptReply,
  input: ScriptInput,
  code: string,
): ToolResult {
  const { files, cut, hosts } = input
  const { error, read } = reply
  const source = { code, files, cut, hosts }
  const real = (path: string) => hosts.get(path)?.real ?? path
  const from = disclosureOf(input, real)
  if (error)
    return {
      ...refuse(errorText(error, reply, source), error.kind !== 'engine'),
      ...from,
    }
  if (reply.empty === 'undefined' && !reply.log.length)
    return { ...refuse(noReturnText(reply, source)), ...from }
  return {
    kind: 'read',
    text: resultText(reply, source),
    // Only files of this call can count as read, whatever the answer names.
    evidencePaths: [
      ...new Set(
        files
          .map((file) => file.path)
          .filter((path) => read.includes(path))
          .map(real),
      ),
    ],
    ...from,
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
  const input = await scriptInput(listOf(args.files), code, ctx)
  if ('kind' in input) return input
  const reply = await run(
    {
      code,
      locale: getModelLocale(),
      files: input.files,
      folders: input.folders,
      milliseconds: Math.max(1, input.end - Date.now()),
    },
    ctx.signal,
  )
  return resultOf(reply, input, code)
}
