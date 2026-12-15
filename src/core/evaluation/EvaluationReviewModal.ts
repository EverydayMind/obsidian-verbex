import { App, Modal } from 'obsidian'

import { field, pick, ui } from './evaluationControls'
import type { Draft, Job } from './evaluationJob'
import { validPaths } from './evaluationPaths'
import { confirmCandidate, confirmedValues, score } from './evaluationReview'
import { scoreSheetBinding } from './scoreSheetBinding'

export class EvaluationReviewModal extends Modal {
  private submitted = false
  constructor(
    app: App,
    private job: Job,
    private save: (drafts: Draft[], confirm: boolean) => Promise<boolean>,
  ) {
    super(app)
  }
  onClose() {
    if (!this.submitted) void this.save(this.job.drafts, false)
  }
  onOpen() {
    const el = this.contentEl,
      j = this.job
    this.titleEl.setText(ui('review'))
    el.createEl('p', { text: ui('note') })
    const refresh: (() => void)[] = []
    const update = () => {
      refresh.forEach((f) => f())
      const valid = validPaths(this.app, j, j.drafts)
      problem.setText(valid ? '' : ui('pathError'))
      button.disabled =
        !valid || !confirmedValues(j, j.drafts) || invalid.size > 0
    }
    const invalid = new Set<number>()
    j.tables.forEach((table, i) => {
      const draft = j.drafts[i]
      el.createEl('h3', {
        text: j.input.candidates[i].name + ' · ' + j.input.sheets[i].path,
      })
      field(el, ui('copyPath'), draft.path ?? '', (v) => {
        draft.path = v
        update()
      })
      const counts = el.createEl('p')
      refresh.push(() => {
        const values = confirmCandidate(j, i, draft)
        invalid.delete(i)
        if (!values) {
          counts.setText('')
          return
        }
        const b = scoreSheetBinding(
          table,
          j.rules.selections[i],
          values,
          j.rules.places,
        )
        if (b.invalid) invalid.add(i)
        counts.setText(
          b.invalid
            ? ui('opinion_limits')
            : [
                ui('operations'),
                b.plans.flat().length,
                ui('plans'),
                b.plans.length,
                ui('manualCells'),
                b.manual.length,
              ].join(' '),
        )
      })
      table.criteria.forEach((c, r) => {
        const cell = j.results[i].cells[r]
        el.createEl('h4', {
          text: [c.group, c.label, [ui('max'), c.max].join(' ')]
            .filter(Boolean)
            .join(' · '),
        })
        const change = (value: string) => {
          draft.values[r] = value
          update()
        }
        if (j.rules.human[i][r])
          field(el, ui('human'), draft.values[r], change, true)
        else {
          el.createDiv({
            text:
              ui('proposed') +
              ' ' +
              (cell.grade && cell.status === 'assessed'
                ? cell.grade
                : ui(cell.status)),
          })
          pick(
            el,
            '',
            ['', ...j.rules.grades.map((g) => g.label)],
            draft.values[r],
            change,
          )
        }
        const points = el.createEl('strong')
        refresh.push(() =>
          points.setText(
            [
              '',
              ui('score'),
              score(j, i, r, draft.values[r]) ?? ui('invalid'),
            ].join(' '),
          ),
        )
        if (!cell) return
        for (const { source: s, quote, matched } of cell.evidence) {
          el.createEl('blockquote', { text: quote })
          el.createDiv({
            text: [
              s.path,
              s.page != null
                ? ui('page') +
                  ' ' +
                  [s.page, s.pageEnd].filter(Boolean).join('–')
                : [
                    ui('section'),
                    s.sectionNumber,
                    ...s.section,
                    ui('lines'),
                    [s.startLine, s.endLine].join('–'),
                  ].join(' '),
              ui(matched ? 'matched' : 'unmatched'),
            ].join(' · '),
          })
        }
        for (const key of ['strengths', 'weaknesses', 'notes'] as const)
          if (cell[key]) el.createEl('p', { text: ui(key) + ' · ' + cell[key] })
      })
      const total = el.createEl('h4')
      refresh.push(() =>
        total.setText(
          [ui('total'), confirmCandidate(j, i, draft)?.total ?? '—'].join(' '),
        ),
      )
      if (!j.rules.selections[i].anchor) return
      const opinion = el
        .createEl('label', { text: ui('opinion') })
        .createEl('textarea')
      opinion.rows = 6
      opinion.value = draft.opinion
      opinion.oninput = () => {
        draft.opinion = opinion.value
        update()
      }
    })
    const problem = el.createEl('p')
    const button = el.createEl('button', {
      text: ui('confirm'),
      cls: 'mod-cta',
    })
    update()
    button.onclick = () => {
      button.disabled = true
      this.submitted = true
      void this.save(j.drafts, true).then((ok) => {
        if (ok) this.close()
        else {
          this.submitted = false
          update()
        }
      })
    }
  }
}
