/** One table of a workbook or a document, read by the plugin for its format. */
export type PluginTable =
  | {
      kind: 'table'
      /** The table as CSV text, its header in the first line. */
      csv: string
      /** How the call may name this table behind the path: `매출` or `2`. */
      pick?: string
      /** What a reader of the values has to know, in the language of the model. */
      notes: string[]
      providerId: string
    }
  /** `reason` is for the model. `providerId`: the plugin whose text is in it. */
  | { kind: 'problem'; reason: string; providerId?: string }

/** Extensions whose tables a plugin reads for a script. */
export const PLUGIN_TABLE_EXTENSIONS = [
  'xlsx',
  'hwp',
  'hwpx',
  'pdf',
  'docx',
] as const

/** Never throws, except when the signal is aborted. `until`: Date.now() at which it gives up. */
export type PluginTableReader = (
  path: string,
  pick: string | undefined,
  options: { signal?: AbortSignal; until: number },
) => Promise<PluginTable>
