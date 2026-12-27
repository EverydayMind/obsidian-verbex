import { TFile } from 'obsidian'

import { L } from '../../i18n/modelText'
import { documentQueue } from '../rag/documentSources/extractionQueue'
import { shouldIndexSource } from '../rag/documentSources/indexableSources'
import { isDocumentKeptOut } from '../rag/documentSources/keptOutDocuments'

import { visibleVaultFiles } from './fileListing'
import {
  ToolArgs,
  ToolExecutionContext,
  ToolResult,
  str,
} from './localToolCommon'
import { executeSearchTool } from './searchLocalTools'
import { exposedReaders } from './sourceReadHint'
import { resolveSearchFolder } from './vaultSearch'

/** Files in which people keep figures and documents. */
const DOCUMENTS = /^(?:xls[xm]?|docx?|pptx?|hwpx?|pdf)$/i
const SHOWN = 5
const HANGUL = /\p{Script=Hangul}/u

const words = (text: string) => [
  ...new Set(
    text
      .normalize('NFC')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => /\p{L}/u.test(word) && [...word].length >= 2),
  ),
]
/** Korean words are joined and carry endings, so one may hold the other: "예산은", "예산집행". */
const sameWord = (a: string, b: string) =>
  a === b ||
  (HANGUL.test(a) && HANGUL.test(b) && (a.includes(b) || b.includes(a)))

/** Only letters are compared. Whether a file belongs to the question is for the model to decide. */
function filesNamedLike(query: string, files: TFile[]): TFile[] {
  const asked = words(query)
  const matches = files
    .map((file) => {
      const name = words(file.basename)
      return {
        file,
        hits: asked.filter((word) => name.some((part) => sameWord(part, word))),
      }
    })
    .filter(({ hits }) => hits.length > 0)
  // A word that few file names hold says more than one that most of them hold.
  const spread = new Map<string, number>()
  for (const { hits } of matches)
    for (const word of hits) spread.set(word, (spread.get(word) ?? 0) + 1)
  const weight = (hits: string[]) =>
    hits.reduce((sum, word) => sum + 1 / (spread.get(word) ?? 1), 0)
  return matches
    .sort(
      (a, b) =>
        weight(b.hits) - weight(a.hits) ||
        a.file.path.localeCompare(b.file.path),
    )
    .map(({ file }) => file)
}

/**
 * The search reads notes, text files and indexed documents. A workbook with the asked figures is not
 * among them, and without a word about it the result reads as "the vault does not have them".
 */
function unsearchedFilesFact(
  query: string,
  found: string,
  ctx: ToolExecutionContext,
  folder?: string,
): string | undefined {
  const { settings } = documentQueue(ctx.app)
  // A result line begins with the path. The words of the search and the text of a hit may hold it too.
  const hits = found.split('\n').map((line) => line.replace(/^\d+\. /, ''))
  const files = filesNamedLike(
    query,
    visibleVaultFiles(ctx.app).filter(
      (file) =>
        DOCUMENTS.test(file.extension) &&
        (!folder || file.path.startsWith(`${folder}/`)) &&
        !shouldIndexSource(file, settings) &&
        !isDocumentKeptOut(file.path, settings),
    ),
  ).filter(({ path }) => !hits.some((line) => line.startsWith(`${path}\t`)))
  if (!files.length) return undefined
  const shown = files.slice(0, SHOWN).map((file) => file.path)
  const more = files.length - shown.length
  // One tool does not read every format.
  const byReader = new Map<string, Set<string>>()
  for (const path of shown) {
    const names = exposedReaders(path, ctx).readers.join(', ')
    const formats = byReader.get(names) ?? new Set<string>()
    byReader.set(names, formats.add(path.split('.').pop()?.toLowerCase() ?? ''))
  }
  const reading = [...byReader]
    .map(([names, set]) => {
      const formats = [...set].join('·')
      return names
        ? L({
            ko: `${formats} 내용은 ${names}로 읽습니다.`,
            en: `Read ${formats} with ${names}.`,
          })
        : L({
            ko: `이번 요청에는 ${formats}를 읽는 도구가 없습니다.`,
            en: `No tool in this request reads ${formats}.`,
          })
    })
    .join(' ')
  return L({
    ko: `이 검색이 내용을 찾아보지 않은 파일 중 이름에 검색어가 든 것: ${shown.join(', ')}${more ? ` 외 ${more}개` : ''}. ${reading}`,
    en: `Files whose contents this search did not look into and whose names hold a search word: ${shown.join(', ')}${more ? ` and ${more} more` : ''}. ${reading}`,
  })
}

/** The search tools, with the files that a search of the vault could not look into. */
export async function executeVaultSearch(
  tool: string,
  args: ToolArgs,
  ctx: ToolExecutionContext,
): Promise<ToolResult> {
  const result = await executeSearchTool(tool, args, ctx)
  if (
    result.kind !== 'read' ||
    (tool !== 'search_vault' && tool !== 'iterative_search')
  )
    return result
  const asked = str(args, 'query')
  // The folder may also stand in the query, as path:. A bad one was refused before this line.
  const folder = resolveSearchFolder(ctx.app, asked, str(args, 'folder'))
  // Keywords replace the query as search words.
  const query = Array.isArray(args.keywords)
    ? args.keywords.map(String).join(' ')
    : (asked ?? '').replace(/(?:^|\s)path:(?:"[^"]*"|\S+)/gi, ' ')
  const fact = unsearchedFilesFact(query, result.text, ctx, folder)
  return fact ? { ...result, text: `${result.text}\n${fact}` } : result
}
