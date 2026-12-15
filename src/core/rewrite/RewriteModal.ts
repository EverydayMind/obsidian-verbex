import { type App, Modal } from 'obsidian'
import { AdvancedLinesDiffComputer } from 'vscode-diff'

import { t } from '../../i18n'

import type { Job } from './journal'
import type { Ports } from './RewriteCoordinator'
import { numericChanges, rewriteStatus } from './rewriteStatus'
import { idOf } from './slices'

export function ui(key: string) {
  const path = 'ui.Rewrite.' + key
  const s = t(path)
  return s === path ? key : s
}
function button(el: HTMLElement, key: string, action: () => void) {
  const b = el.createEl('button', { text: ui(key) })
  b.onclick = action
  return b
}
function fact(el: HTMLElement, key: string, value: string | number) {
  el.createEl('p', { text: [ui(key), value].join(' · ') })
}
type Prep = Parameters<Ports['confirmPrep']>[0]
function preparation(el: HTMLElement, f: Prep) {
  el.createEl('h4', { text: f.input.path })
  fact(el, 'instruction', f.input.userInstruction)
  if (f.input.guidance) fact(el, 'guidance', f.input.guidance)
  fact(el, 'targets', f.targets)
  fact(el, 'slices', f.slices)
  fact(el, 'expected', f.expectedCalls)
  fact(el, 'calls', f.maxCalls)
  fact(el, 'minutes', f.maxMinutes)
  for (const reason of [
    'outline',
    'protected',
    'formatting_not_preserved',
    'oversize',
    'empty',
    'out_of_scope',
  ]) {
    const rows = f.excluded.filter((r) => r.reason === reason)
    const details = el.createEl('details')
    details.createEl('summary', { text: [ui(reason), rows.length].join(' · ') })
    details.ontoggle = () => {
      if (details.open && details.childElementCount === 1)
        for (const r of rows)
          details.createEl('p', { text: r.id + ' · ' + r.preview })
    }
  }
  el.createEl('p', { text: ui('atomicity') })
}

const computer = new AdvancedLinesDiffComputer()
function comparison(el: HTMLElement, before: string, after: string) {
  const a = Array.from(before),
    b = Array.from(after)
  const changes = computer.computeDiff(a, b, {
    ignoreTrimWhitespace: false,
    computeMoves: false,
    maxComputationTimeMs: 8,
  }).changes
  function show(
    key: string,
    chars: string[],
    side: 'originalRange' | 'modifiedRange',
  ) {
    el.createEl('strong', { text: ui(key) })
    const line = el.createEl('p', { cls: 'verbex-rewrite-text' })
    let pos = 0
    for (const change of changes) {
      const start = change[side].startLineNumber - 1,
        end = change[side].endLineNumberExclusive - 1
      line.append(chars.slice(pos, start).join(''))
      if (end > start)
        line.createEl('mark', { text: chars.slice(start, end).join('') })
      pos = end
    }
    line.append(chars.slice(pos).join(''))
  }
  show('before', a, 'originalRange')
  show('after', b, 'modifiedRange')
}
function proposal(el: HTMLElement, job: Job, i: number) {
  const p = job.snapshot.paragraphs[i],
    row = job.rows[i]
  comparison(el, p.text, row.text ?? '')
  fact(el, 'formatting', p.formatting.preserveFormatting)
  const f = row.facts
  if (!f) return
  fact(el, 'ratio', Number(f.lengthRatio.toFixed(3)))
  for (const key of ['removed', 'added'] as const)
    if (f.numbers[key].length)
      fact(el, key, f.numbers[key].map((n) => n.raw).join(', '))
  for (const pair of f.numbers.same_value_different_text)
    fact(el, 'equivalent', pair.before.raw + ' → ' + pair.after.raw)
  if (f.leading.changed)
    fact(
      el,
      'marker',
      [f.leading.before ?? '—', f.leading.after ?? '—'].join(' → '),
    )
  if (f.missingReferences.length)
    fact(el, 'refs', f.missingReferences.join(', '))
}
export function reviewList(el: HTMLElement, job: Job, blocked: number[]) {
  const { states } = rewriteStatus(job)
  el.createEl('h4', { text: job.input.path })
  for (const key of ['no_proposal', 'unresolved', 'oversize'] as const)
    fact(el, key, states[key])
  const unknown = job.batches.at(-1)?.status === 'unknown'
  const stale = blocked.length
    ? blocked
    : job.rows.flatMap((r, i) => (r.stale ? [i] : []))
  if (stale.length) {
    const group = el.createEl('details')
    group.createEl('summary', {
      text: [ui(unknown ? 'unknown' : 'stale'), stale.length].join(' · '),
    })
    group.open = !!blocked.length
    group.createEl('p', {
      cls: 'verbex-rewrite-text',
      text: stale
        .map(
          (i) => idOf(i) + ' · ' + job.snapshot.paragraphs[i].text.slice(0, 80),
        )
        .join('\n'),
    })
  }
  const indices = blocked.length
    ? []
    : job.rows.flatMap((r, i) =>
        r.status === 'proposed' && !r.stale ? [i] : [],
      )
  const selected = new Set(indices.map(idOf))
  if (!indices.length) return selected
  const filter = el
    .createEl('label', { text: ui('filter') })
    .createEl('input', { type: 'checkbox' })
  let page = 0
  const controls = el.createDiv()
  const list = el.createDiv()
  const count = controls.createEl('span')
  function update() {
    count.setText(
      [ui('selected'), [selected.size, indices.length].join('/')].join(' '),
    )
  }
  button(controls, 'select', () => {
    for (const i of indices) selected.add(idOf(i))
    render()
  })
  button(controls, 'clear', () => {
    selected.clear()
    render()
  })
  const prev = button(controls, 'previous', () => {
    page--
    render()
  })
  const counter = controls.createEl('span')
  const next = button(controls, 'next', () => {
    page++
    render()
  })
  function render() {
    update()
    list.empty()
    const visible = filter.checked
      ? indices.filter((i) => {
          const row = job.rows[i],
            f = row.facts
          return (
            numericChanges(row) ||
            f?.leading.changed === true ||
            !!f?.missingReferences.length ||
            f?.lengthRatio !== 1 ||
            job.snapshot.paragraphs[i].formatting.preserveFormatting !== 'full'
          )
        })
      : indices
    const total = Math.max(1, Math.ceil(visible.length / 50))
    prev.disabled = page === 0
    next.disabled = page + 1 >= total
    counter.setText([page + 1, total].join('/'))
    for (const i of visible.slice(page * 50, page * 50 + 50)) {
      const id = idOf(i)
      list.createEl('hr')
      const box = list
        .createEl('label', { text: id })
        .createEl('input', { type: 'checkbox' })
      box.checked = selected.has(id)
      box.onchange = () => {
        if (box.checked) selected.add(id)
        else selected.delete(id)
        update()
      }
      proposal(list, job, i)
    }
  }
  filter.onchange = () => {
    page = 0
    render()
  }
  render()
  return selected
}

export class RewriteModal extends Modal {
  constructor(
    app: App,
    private data: Prep | Job,
    private blocked: number[],
    private resolve: (value: string[] | null) => void,
    private signal: AbortSignal,
  ) {
    super(app)
  }
  private abort = () => this.close()
  onOpen() {
    const el = this.contentEl
    const prep = 'targets' in this.data
    this.titleEl.setText(ui(prep ? 'prep' : 'review'))
    let selection = new Set<string>()
    if ('targets' in this.data) preparation(el, this.data)
    else selection = reviewList(el, this.data, this.blocked)
    const actions = el.createDiv({ cls: 'modal-button-container' })
    if (!this.blocked.length) button(actions, 'cancel', this.abort)
    button(actions, prep || this.blocked.length ? 'confirm' : 'proceed', () => {
      this.resolve([...selection])
      this.close()
    }).addClass('mod-cta')
    if (this.signal.aborted) this.close()
    else this.signal.addEventListener('abort', this.abort, { once: true })
  }
  onClose() {
    this.signal.removeEventListener('abort', this.abort)
    this.resolve(null)
    this.contentEl.empty()
  }
}
