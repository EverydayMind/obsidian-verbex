import { App } from 'obsidian'

import { SemanticSearchProvider } from '../../context/ContextBuilder'
import type { LexicalIndexRepository } from '../../context/LexicalIndex'
import type { ProviderRuntime } from '../../provider/ToolProviderHub'
import type { VerbexSettings } from '../../settings/schema/setting.types'
import type { ChangeOutcome } from '../../workflow/StepExecutor'
import type { AgentToolOutcome } from '../llm/toolOutcome'
import {
  type ReportStylePorts,
  ReportStyleService,
} from '../report-style/service'
import { VaultConventionsService } from '../vault-conventions/VaultConventionsService'

import { aiPrivateErrorResult, guardLocalToolCall } from './aiPrivateLocalRead'
import { createContextForestTool } from './contextForestTool'
import { executeRestore } from './executeRestore'
import { TidyLedger, executeFamilyTool } from './familyLocalTools'
import { executeFileToolWithMentions } from './fileLocalTools'
import { assertIndexArguments, executeIndexTool } from './indexLocalTools'
import { type LocalExecutionContext, exposedNames } from './localCallFacts'
import { createLocalCensus } from './localCensus'
import { NOTE_LOCAL_NAMES, SEARCH_LOCAL_NAMES } from './localDispatchNames'
import { createLocalQuerySessions } from './localQuerySessions'
import { checkLocalResult } from './localResult'
import {
  DEFAULT_TOOL_REQUEST_LOG,
  FILE_LOCAL_TOOL_NAMES,
  type ToolArgs,
  type ToolExecutionContext,
  type ToolResult,
  assertLocalToolPaths,
  extractLinks,
  formatToolRequestEntry,
} from './localToolCommon'
import { executeNoteTool } from './noteLocalTools'
import { assertQueryWorkflow, queryExports } from './queryExportDispatch'
import { getReportStyleToolDefinitions } from './reportStyleTools'
import { readerProviders } from './sourceReadHint'
import { executeVaultSearch } from './unsearchedFiles'

export { DEFAULT_TOOL_REQUEST_LOG, extractLinks, formatToolRequestEntry }
export type { ToolResult, ToolArgs, ToolExecutionContext }

export class LocalToolRegistry {
  basesEngine?: import('../obsidian-core/basesEngine').BasesEngine
  restoreLastChange?: (
    runId: string,
    signal?: AbortSignal,
  ) => Promise<AgentToolOutcome>
  private readonly reportStyles = new ReportStyleService(this.app)
  private readonly searchContextTree: ReturnType<typeof createContextForestTool>
  /** Memory-only: a plugin restart expires every exhaustive query cursor. */
  private readonly querySessions = createLocalQuerySessions()
  private readonly tidyLedger = new TidyLedger()
  readonly census = createLocalCensus(
    this.querySessions.obsidianQueryLinesSessions,
    () => this.app,
    () => this.getSettings?.(),
  )
  constructor(
    private app: App,
    private getContextBudget: () => number = () => 32000,
    private getSemanticProvider?: () => Promise<SemanticSearchProvider | null>,
    private getToolRequestLogPath: () => string = () =>
      DEFAULT_TOOL_REQUEST_LOG,
    private getPriorityFolder: () => string = () => '',
    private providerRegistry?: ProviderRuntime,
    lexicalIndex?: LexicalIndexRepository | null,
    private getSettings?: () => VerbexSettings,
    private semanticCallbacks?: import('./localToolCommon').SemanticCallbacks,
    private readonly conventions = new VaultConventionsService(app),
  ) {
    this.searchContextTree = createContextForestTool({
      app: this.app,
      getContextBudget: this.getContextBudget,
      getSettings: this.getSettings,
      lexicalIndex,
      getSemanticProvider: this.getSemanticProvider,
    })
  }

  setReportStylePorts(ports: ReportStylePorts): void {
    this.reportStyles.setPorts(ports)
  }
  finalizeReportStyleOutcome(
    outcome: ChangeOutcome,
    base: AgentToolOutcome,
    runId?: string,
  ): Promise<AgentToolOutcome> {
    if (runId) this.tidyLedger.record(runId, outcome)
    return this.reportStyles.finalizeOutcome(outcome, base)
  }

  async execute(
    tool: string,
    args: ToolArgs,
    providerContext?: LocalExecutionContext,
    workflow = false,
  ): Promise<ToolResult> {
    if (this.providerRegistry?.hasTool(tool))
      return this.providerRegistry.executeTool(tool, args, providerContext)
    return checkLocalResult(
      this.app,
      await this.executeLocal(tool, args, providerContext, workflow),
      { tool, args },
    )
  }

  private async executeLocal(
    tool: string,
    args: ToolArgs,
    providerContext: LocalExecutionContext | undefined,
    workflow: boolean,
  ): Promise<ToolResult> {
    try {
      assertIndexArguments(tool, args)
      assertQueryWorkflow(tool, workflow)
      if (tool === 'restore_last_change')
        return await executeRestore(
          this.restoreLastChange,
          providerContext?.runId,
          providerContext?.signal,
        )
      assertLocalToolPaths(this.app, tool, args, this.getSettings?.())
    } catch (error) {
      return { kind: 'error', message: (error as Error).message }
    }
    const ctx: ToolExecutionContext = {
      app: this.app,
      configFolders: this.getSettings?.(),
      basesEngine: this.basesEngine,
      ...this.semanticCallbacks,
      getContextBudget: this.getContextBudget,
      getSemanticProvider: this.getSemanticProvider,
      getToolRequestLogPath: this.getToolRequestLogPath,
      getPriorityFolder: this.getPriorityFolder,
      exposedToolNames: exposedNames(providerContext),
      readFilesTokenLimit: providerContext?.readFilesTokenLimit,
      readerProviders: readerProviders(
        this.providerRegistry?.native?.getStatuses(),
      ),
      pendingApprovals: this.providerRegistry?.pendingPluginApprovals,
      signal: providerContext?.signal,
      conversationId: providerContext?.runId,
      ...this.querySessions,
    }
    const refused = guardLocalToolCall(
      tool,
      args,
      ctx,
      (name) => this.providerRegistry?.nativeToolReady?.(name) !== false,
    )
    if (refused) return refused

    try {
      if (
        getReportStyleToolDefinitions().some(
          (item) => item.function.name === tool,
        )
      )
        return await this.reportStyles.execute(
          tool,
          args,
          providerContext?.signal,
        )
      if (Object.hasOwn(queryExports, tool))
        return await queryExports[tool](args, ctx)
      const familyResult = executeFamilyTool(
        tool,
        args,
        ctx,
        this.tidyLedger,
        this.conventions,
        this.getSettings,
        workflow,
      )
      if (familyResult) return await familyResult
      if (tool === 'search_context_tree')
        return await this.searchContextTree(args)
      if (FILE_LOCAL_TOOL_NAMES.includes(tool))
        return await executeFileToolWithMentions(tool, args, ctx)
      if (SEARCH_LOCAL_NAMES.includes(tool))
        return await executeVaultSearch(tool, args, ctx)
      if (NOTE_LOCAL_NAMES.includes(tool))
        return await executeNoteTool(tool, args, ctx)
      if (['checklist_next', 'verify_wiki_links', 'audit_index'].includes(tool))
        return await executeIndexTool(tool, args, ctx)
      return { kind: 'error', message: `Unknown tool: ${tool}` }
    } catch (error) {
      const refusal = aiPrivateErrorResult(error)
      if (refusal) return refusal
      return {
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }
}
