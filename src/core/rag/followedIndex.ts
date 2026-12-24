export class FollowedIndex<Source, Snapshot extends object> {
  private active?: Source
  private snapshot?: Snapshot
  private changed = new Set<string>()
  private running?: Promise<Snapshot | undefined>
  private cancel?: () => void

  constructor(
    private readonly read: (
      source: Source,
      inUse: () => boolean,
      previous?: Snapshot,
      paths?: Set<string>,
    ) => Promise<Snapshot | undefined>,
    private readonly sameSource: (previous: Source, current: Source) => boolean,
  ) {}

  get source(): Source | undefined {
    return this.active
  }

  async get(source: () => Source | null): Promise<Snapshot | undefined> {
    for (;;) {
      const current = source()
      if (current === null) return
      if (this.active === undefined || !this.sameSource(this.active, current)) {
        if (this.running) {
          await this.running.catch(() => undefined)
          continue
        }
        this.reset()
        this.active = current
      }
      if (!this.running && this.snapshot && !this.changed.size)
        return this.snapshot
      const pending = this.changed.size ? this.changed : undefined
      const result = await (this.running ?? this.start(current))
      // A caller arriving in the last round may need the next run.
      if (result && pending !== this.changed) return result
    }
  }

  markChanged(paths: readonly string[]): void {
    if (this.snapshot || this.running)
      for (const path of paths) this.changed.add(path)
  }

  reset(): void {
    this.cancel?.()
    this.cancel = undefined
    this.active = undefined
    this.snapshot = undefined
    this.changed = new Set()
    this.running = undefined
  }

  private start(source: Source): Promise<Snapshot | undefined> {
    const canceled = new Promise<undefined>((resolve) => {
      this.cancel = () => resolve(undefined)
    })
    const running: Promise<Snapshot | undefined> = Promise.race([
      canceled,
      Promise.resolve().then(() =>
        this.run(source, () => this.running === running),
      ),
    ]).finally(() => {
      if (this.running === running) {
        this.running = undefined
        this.cancel = undefined
      }
    })
    this.running = running
    return running
  }

  private async run(source: Source, inUse: () => boolean) {
    if (!inUse()) return
    for (let round = this.snapshot ? 0 : -1; round < 5; round++) {
      if (this.snapshot && !this.changed.size) break
      const paths = this.changed
      this.changed = new Set()
      try {
        const next = await this.read(source, inUse, this.snapshot, paths)
        if (!next || !inUse()) return
        this.snapshot = next
      } catch (error) {
        if (!inUse()) return
        for (const path of paths) this.changed.add(path)
        throw error
      }
    }
    return this.snapshot
  }
}
