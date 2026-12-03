// Sizing constants calibrated to Obsidian Canvas's default ~16px body font:
// ~0.5em (8px) per Latin character and ~1em (16px, 2 units per Unicode East
// Asian Width "W"/"F") for wide characters, 24px line height
// (~1.5x font), 40px horizontal padding (20px each side), 32px vertical
// padding (16px each).
export const DEFAULT_TEXT_WIDTH = 250
export const DEFAULT_TEXT_HEIGHT = 60
export const MAX_TEXT_WIDTH = 600
export const MAX_TEXT_HEIGHT = 600
const PX_PER_UNIT = 8
const WIDE_UNIT_MULTIPLIER = 2
const LINE_HEIGHT = 24
const HEADING_LINE_MULTIPLIER = 1.5
const PADDING_X = 40
const PADDING_Y = 32
const GRID_STEP = 10

const HEADING_RE = /^#{1,6}\s/

function isWideCodePoint(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x2fffd) ||
    (code >= 0x30000 && code <= 0x3fffd)
  )
}

function lineDisplayPx(line: string): number {
  let units = 0
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0
    // Approximate a tab as four units, regardless of its column.
    units += ch === '\t' ? 4 : isWideCodePoint(code) ? WIDE_UNIT_MULTIPLIER : 1
  }
  return units * PX_PER_UNIT
}

function roundUpToGrid(value: number): number {
  return Math.ceil(value / GRID_STEP) * GRID_STEP
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function textNodeSize(text: string): { width: number; height: number } {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const lineWidths = lines.map(lineDisplayPx)
  let maxLinePx = 0
  for (const lineWidth of lineWidths) maxLinePx = Math.max(maxLinePx, lineWidth)

  if (lines.length === 1 && maxLinePx <= DEFAULT_TEXT_WIDTH - PADDING_X) {
    return { width: DEFAULT_TEXT_WIDTH, height: DEFAULT_TEXT_HEIGHT }
  }

  const width = clamp(
    roundUpToGrid(maxLinePx + PADDING_X),
    DEFAULT_TEXT_WIDTH,
    MAX_TEXT_WIDTH,
  )
  const innerWidth = width - PADDING_X

  let totalLineHeight = 0
  for (let i = 0; i < lines.length; i += 1) {
    const wrappedLines =
      lineWidths[i] === 0 ? 1 : Math.ceil(lineWidths[i] / innerWidth)
    const multiplier = HEADING_RE.test(lines[i]) ? HEADING_LINE_MULTIPLIER : 1
    totalLineHeight += wrappedLines * LINE_HEIGHT * multiplier
  }

  const height = clamp(
    roundUpToGrid(totalLineHeight + PADDING_Y),
    DEFAULT_TEXT_HEIGHT,
    MAX_TEXT_HEIGHT,
  )

  return { width, height }
}
