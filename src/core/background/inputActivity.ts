export class InputActivityTracker {
  private lastInput: number | null = null

  noteInput(now = Date.now()): void {
    this.lastInput = now
  }

  lastInputAt(): number | null {
    return this.lastInput
  }
}

export const INPUT_IDLE_GATES = {
  lexical: { quietMs: 1_500, maxDeferMs: 30_000 },
  lexicalPersist: { quietMs: 30_000, maxDeferMs: 600_000 },
  embedding: { quietMs: 10_000, maxDeferMs: 300_000 },
  databaseSave: { quietMs: 60_000, maxDeferMs: 900_000 },
} as const
