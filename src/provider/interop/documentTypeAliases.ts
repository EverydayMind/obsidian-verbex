const documentTypeAliases = [
  {
    expressions: [
      '한글 파일',
      '한글파일',
      '한글 문서',
      '한글문서',
      '아래아한글',
      'hangul file',
      'hangul document',
      'hancom hangul',
      'hancom document',
      'hanword document',
      'hangul documents',
      'hwp',
    ],
    resourceTypes: ['.hwp', '.hwpx'],
    matchKoreanSubstring: true,
  },
  {
    expressions: [
      'ppt',
      '파워포인트',
      '피피티',
      '발표자료',
      '발표 자료',
      'powerpoint',
      'slide deck',
    ],
    resourceTypes: ['.ppt', '.pptx'],
  },
  {
    expressions: ['pdf'],
    resourceTypes: ['.pdf'],
  },
  {
    expressions: ['워드 파일', '워드 문서', 'word document', 'word file'],
    resourceTypes: ['.doc', '.docx'],
  },
] as const

export function requestedResourceTypes(requestText?: string): Set<string> {
  const text = requestText?.toLowerCase() ?? ''
  const types = new Set<string>()
  for (const alias of documentTypeAliases) {
    if (
      alias.expressions.some((expression) =>
        /^[a-z ]+$/.test(expression)
          ? new RegExp(
              `\\b${expression === 'hwp' ? 'hwpx?' : expression.replace(/\b(file|document)\b/g, '$1s?')}\\b`,
              'i',
            ).test(text)
          : 'matchKoreanSubstring' in alias
            ? text.includes(expression)
            : new RegExp(
                `(?<![\\p{L}\\p{N}_])${expression}(?:로|으로|에서|에|을|를|이|가|은|는|도|와|과|의|만|까지)?(?![\\p{L}\\p{N}_])`,
                'u',
              ).test(text),
      )
    ) {
      for (const type of alias.resourceTypes) types.add(type)
    }
  }
  return types
}

// "open tab" alone is also an order, as in "open tab Settings of the workbook".
const PAGE = '(?:web\\s*)?(?:tab|page|site|website)\\b'
const OPEN_PAGE = [
  /(?:^|[\s("'‘“])(?:이|지금|현재|열린|연|열어\s*(?:둔|놓은)|띄운|띄워\s*(?:둔|놓은)|보고\s*있는|보는)\s+(?:웹\s*)?(?:탭|페이지|사이트)/,
  new RegExp(
    `\\b(?:this|current|(?:the|my)\\s+(?:open|opened|active))\\s+${PAGE}`,
    'i',
  ),
  new RegExp(
    `\\bthe\\s+${PAGE}\\s+(?:(?:that|which)\\s+)?(?:is\\s+open|(?:i|we)(?:['’]ve|\\s+have|\\s+just)?\\s+open(?:ed)?|(?:i|we)(?:['’](?:m|re)|\\s+(?:am|are))\\s+(?:on|viewing|reading|looking\\s+at))\\b`,
    'i',
  ),
]

/** Whether the person points at the web page that is open, as in "이 탭" or "this page". */
export const pointsAtOpenPage = (requestText = ''): boolean =>
  OPEN_PAGE.some((phrase) => phrase.test(requestText))
