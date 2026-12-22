import type { LinesCoverage } from '../core/tools/obsidianQueryLinesFacts'
import type { NotesCoverage } from '../core/tools/obsidianQueryNotesFacts'

type Page = LinesCoverage | NotesCoverage

/** A tool can finish scanning even when a page did not fit in the request. */
export class QueryDeliveryGaps {
  private readonly delivered = new Set<string>()
  private readonly missing = new Map<string, Set<string>>()

  record(page: Page, truncated: boolean): void {
    if (page.invalidated) return
    const cursor = page.replayCursor
    const session = cursor.split('.')[0]
    if (!truncated) {
      this.delivered.add(cursor)
      this.missing.get(session)?.delete(cursor)
    } else if (!this.delivered.has(cursor)) {
      let missing = this.missing.get(session)
      if (!missing) this.missing.set(session, (missing = new Set()))
      missing.add(cursor)
    }
  }

  apply(page: Page): Page {
    const missing = this.missing.get(page.replayCursor.split('.')[0])
    if (page.invalidated || !missing?.size) return page
    const [cursor] = missing
    return { ...page, cursor, deliveryComplete: false }
  }
}
