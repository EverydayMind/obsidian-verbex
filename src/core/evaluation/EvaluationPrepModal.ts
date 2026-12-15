import { App, Modal } from 'obsidian'

import { criteriaTables } from './criteriaTable'
import { field, pick, ui } from './evaluationControls'
import { type Job, type Rules, expected } from './evaluationJob'
import { anchors, prepared, selectTables, structure } from './evaluationReview'

export class EvaluationPrepModal extends Modal {
  private acknowledge = false
  private customLimit = false
  private update = () => {}
  constructor(
    app: App,
    private job: Job,
    private approve: (rules: Rules) => Promise<boolean>,
  ) {
    super(app)
  }
  onOpen() {
    this.titleEl.setText(ui('prep'))
    this.draw()
  }
  private reselect(i: number) {
    const j = this.job
    const { calls, human } = j.rules
    selectTables(j)
    j.rules.human.forEach((_, k) => {
      if (k !== i) j.rules.human[k] = human[k]
    })
    j.rules.calls = this.customLimit ? calls : Math.max(1, 4 * expected(j))
    this.draw()
  }
  private draw() {
    const el = this.contentEl
    el.empty()
    const j = this.job,
      { rules } = j
    if (j.input.guidance) el.createEl('p', { text: j.input.guidance })
    el.createEl('h4', { text: ui('sources') })
    const showSource = (path: string) => {
      const f = j.sources.find((s) => s.path === path)?.facts
      if (!f) return
      el.createEl('p', {
        text: [
          path,
          f.origin && ui(f.origin),
          ui(
            f.status === 'provider_unavailable'
              ? 'unavailable'
              : f.status === 'empty'
                ? 'noText'
                : f.status,
          ),
          f.approvalNeeded && ui('approval'),
          (f.needs_ocr || f.ocrCandidatePages?.length) &&
            [ui('ocr'), f.ocrCandidatePages?.join(', ')].join(' '),
          f.truncated && ui('truncated'),
        ]
          .filter(Boolean)
          .join(' · '),
      })
    }
    if (j.input.criteria_source) showSource(j.input.criteria_source)
    const incomplete = j.sources.some(
      ({ facts: f }) =>
        f.status !== 'ok' ||
        f.truncated === true ||
        f.needs_ocr === true ||
        f.ocrCandidatePages?.length,
    )
    j.input.candidates.forEach(({ name, sources }, i) => {
      el.createEl('h3', { text: name + ' · ' + j.input.sheets[i].path })
      sources.forEach(showSource)
      this.sheet(el, i)
    })
    if (
      new Set(
        j.tables.map((table, i) => {
          if (!table) return ''
          const grid = j.inspections[i].tables[table.index]
          return JSON.stringify([
            structure(table),
            grid.rowCount,
            grid.colCount,
            grid.cells.map(({ row, col, rowSpan, colSpan }) => [
              row,
              col,
              rowSpan,
              colSpan,
            ]),
          ])
        }),
      ).size > 1
    )
      el.createEl('p', { cls: 'mod-warning', text: ui('different') })
    if (incomplete) {
      const check = el
        .createEl('label', { text: ui('incomplete') })
        .createEl('input', { type: 'checkbox' })
      check.checked = this.acknowledge
      check.onchange = () => {
        this.acknowledge = check.checked
        this.update()
      }
    }
    el.createEl('h4', { text: ui('grade') })
    rules.grades.forEach((g, i) => {
      const row = el.createDiv()
      field(row, '', g.label, (v) => {
        g.label = v
        this.update()
      })
      field(
        row,
        '%',
        String(g.percent),
        (v) => {
          g.percent = v ? Number(v) : NaN
          this.update()
        },
        true,
      )
      row.createEl('button', { text: ui('remove') }).onclick = () => {
        rules.grades.splice(i, 1)
        this.draw()
      }
    })
    el.createEl('button', { text: ui('add') }).onclick = () => {
      rules.grades.push({ label: '', percent: 0 })
      this.draw()
    }
    field(
      el.createDiv(),
      ui('precision'),
      String(rules.places),
      (v) => {
        rules.places = v ? Number(v) : NaN
        this.update()
      },
      true,
    )
    const estimate = el.createEl('p')
    const calls = field(
      el.createDiv(),
      ui('calls'),
      String(rules.calls),
      (v) => {
        this.customLimit = true
        rules.calls = Number(v)
        this.update()
      },
      true,
    )
    field(
      el.createDiv(),
      ui('minutes'),
      String(rules.minutes),
      (v) => {
        rules.minutes = Number(v)
        this.update()
      },
      true,
    )
    el.createEl('p', { text: ui('record') })
    const start = el.createEl('button', { text: ui('start'), cls: 'mod-cta' })
    this.update = () => {
      estimate.setText([ui('expected'), expected(j)].join(' '))
      if (!this.customLimit) {
        rules.calls = Math.max(1, 4 * expected(j))
        calls.value = String(rules.calls)
      }
      start.disabled = !prepared(j) || (incomplete && !this.acknowledge)
    }
    this.update()
    start.onclick = () => {
      start.disabled = true
      void this.approve(rules).then((ok) => {
        if (ok) this.close()
        else this.update()
      })
    }
  }
  private sheet(el: HTMLElement, i: number) {
    const j = this.job,
      choice = j.rules.selections[i],
      inspection = j.inspections[i]
    const { candidates } = criteriaTables(inspection.tables)
    if (inspection.truncated) el.createEl('p', { text: ui('truncated') })
    if (!candidates.length) {
      el.createEl('p', { text: ui('empty') })
      return
    }
    const selector = pick(
      el,
      ui('table'),
      ['', ...candidates.map((t) => String(t.index + 1))],
      choice.index === undefined ? '' : String(choice.index + 1),
      (v) => {
        j.rules.selections[i] = {
          index: v ? Number(v) - 1 : undefined,
          columns: {},
        }
        this.reselect(i)
      },
    )
    candidates.forEach((t, k) => {
      selector.options[k + 1].text +=
        ' · ' +
        inspection.tables[t.index].cells
          .slice(0, 6)
          .map((c) => c.text)
          .join(' / ')
    })
    const table = j.tables[i]
    if (!table) return
    for (const [role, c] of Object.entries(table.columns)) {
      if (c.cols.length < 2) continue
      const select = pick(
        el,
        ui(role),
        ['', ...c.cols.map((n) => String(n + 1))],
        c.header ? String(c.header.col + 1) : '',
        (v) => {
          choice.columns = {
            ...choice.columns,
            [role]: v ? Number(v) - 1 : undefined,
          }
          this.reselect(i)
        },
      )
      c.cols.forEach((col, k) => {
        select.options[k + 1].text +=
          ' · ' +
          inspection.tables[table.index].cells
            .filter((cell) => cell.col === col)
            .slice(0, 3)
            .map((cell) => cell.text)
            .join(' / ')
      })
    }
    const modes = [ui('model'), ui('human')]
    table.criteria.forEach((c, r) => {
      const row = el.createEl('p')
      row.createEl('strong', {
        text: [c.group, c.label, c.max]
          .filter((x) => x !== undefined)
          .join(' · '),
      })
      row.createDiv({
        text: [
          c.match?.equals,
          ui(c.autoRecordable ? 'auto' : 'manual'),
          ...c.reasons.map(ui),
        ]
          .filter(Boolean)
          .join(' · '),
      })
      pick(row, '', modes, modes[Number(j.rules.human[i][r])], (v) => {
        j.rules.human[i][r] = v === modes[1]
        this.update()
      })
    })
    for (const sum of table.totals)
      el.createDiv({
        text: [ui('subtotal'), sum.group, sum.label, sum.max].join(' · '),
      })
    const list = anchors(j, i)
    const options = [
      ui('none'),
      ...list.map((p) => [p.section, p.paragraph, p.text].join(' · ')),
    ]
    pick(
      el,
      ui('anchor'),
      options,
      options[choice.anchor ? list.indexOf(choice.anchor) + 1 : 0],
      (v) => {
        choice.anchor = list[options.indexOf(v) - 1]
        this.update()
      },
    )
  }
}
