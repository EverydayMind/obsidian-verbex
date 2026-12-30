import { type ModelLocale, getModelLocale } from '../../i18n/modelLocale'
import { tool } from '../tools/toolHelper'

export function getVaultCalculationDefinitions(
  _locale: ModelLocale = getModelLocale(),
) {
  return [
    tool(
      'date_calc',
      "Calculate signed days from from to to, days excluding weekends (earlier date excluded, later date included; negative when to precedes from), each date's weekday and ISO week, or add_days to from. With no arguments return today and its weekday. dates compares 1 to 50 dates with from; add_days applies to each. Holidays are not considered.",
      {
        from: {
          type: 'string',
          description: 'Start date YYYY-MM-DD; defaults to today.',
        },
        to: {
          type: 'string',
          description: 'End date YYYY-MM-DD; cannot be combined with add_days.',
        },
        dates: {
          type: 'array',
          items: { type: 'string' },
          description: 'Dates YYYY-MM-DD; cannot be combined with to.',
        },
        add_days: {
          type: 'number',
          minimum: -36500,
          maximum: 36500,
          description: 'Integer number of days to add.',
        },
      },
    ),
    tool(
      'calculate',
      'Evaluate + - * / ^ and parentheses in exact decimal arithmetic, so that money, tax, interest, exchange and allocations come out right to the last digit. sum, avg, min, max, median and count aggregate values; stdev gives the sample and stdevp the population standard deviation; abs gives absolute value; sqrt gives square root; round(x, n) rounds half up, trunc(x, n) cuts off, floor(x, n) and ceil(x, n) round down and up, to n decimals: n = 0 is a whole unit, -1 tens, -3 thousands; pct_change(a, b) gives percent change from a to b; share(a, total) gives percentage share. Separate up to 20 expressions with ; to evaluate them in one call. Example: avg(99.4, 94.5, 110.3); round(1100000 / 1.1); trunc(1234567 * 0.033, -1). Do not use thousands separators: commas separate function arguments. Two dates YYYY-MM-DD can be subtracted (gives days), and whole days added to or subtracted from a date.',
      {
        expression: {
          type: 'string',
          maxLength: 2000,
          description: 'Arithmetic expression.',
        },
      },
      ['expression'],
    ),
  ]
}
