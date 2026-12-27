import { L } from '../../i18n/modelText'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import { executeCoreTool, isCoreTool } from '../obsidian-core/coreLocalTools'
import { RUN_SCRIPT } from '../script/scriptSwitch'
import { executeRunScript } from '../script/scriptTool'
import { TidyLedger, executeTidyTool, isTidyTool } from '../tidy/tidyLocalTools'
import { executeConventionTool } from '../vault-conventions/conventionLocalTools'
import { isConventionTool } from '../vault-conventions/conventionTools'
import type { VaultConventionsService } from '../vault-conventions/VaultConventionsService'
import { executeVaultFactTool } from '../vault-facts/vaultFactLocalTools'
import { isVaultFactTool } from '../vault-facts/vaultFactTools'

import type {
  ToolArgs,
  ToolExecutionContext,
  ToolResult,
} from './localToolCommon'

export { TidyLedger }

export function executeFamilyTool(
  tool: string,
  args: ToolArgs,
  ctx: ToolExecutionContext,
  tidyLedger: TidyLedger,
  conventions: VaultConventionsService,
  settings?: () => VerbexSettings,
  workflow = false,
): Promise<ToolResult> | undefined {
  if (isTidyTool(tool)) return executeTidyTool(tool, args, ctx, tidyLedger)
  if (isVaultFactTool(tool)) return executeVaultFactTool(tool, args, ctx)
  if (isCoreTool(tool)) return executeCoreTool(tool, args, ctx)
  if (tool === RUN_SCRIPT) return executeRunScript(args, ctx)
  if (isConventionTool(tool)) {
    if (workflow)
      return Promise.resolve({
        kind: 'error',
        message: L({
          ko: '볼트 관행 도구는 채팅 에이전트에서 호출합니다.',
          en: 'Call vault convention tools from the chat agent.',
        }),
      })
    return executeConventionTool(tool, args, ctx, conventions, settings)
  }
  return undefined
}
