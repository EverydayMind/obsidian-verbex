import DecimalJs from 'decimal.js'

/**
 * Decimal numbers for amounts that must come out right to the last digit. Binary numbers make 28 of
 * round(0.285 * 100, 0), and lose the last digit of 1234567890123456 + 1.
 */
export const Decimal = DecimalJs.clone({
  precision: 60,
  rounding: DecimalJs.ROUND_HALF_UP,
  // Wider than any result, so that a step on the way to it does not overflow.
  maxE: 5000,
  minE: -5000,
})
export type Decimal = DecimalJs

/** Whether a result is a number of the size that other programs can hold. */
export const inRange = (value: Decimal): boolean =>
  value.isFinite() && value.abs().lt('1e309')

/** Digits that a calculation keeps; those behind them are left over from a quotient or a root that had to be cut. */
const KEPT = 50

/** A value without the traces of a cut quotient: 1/3*3 is 1. */
export const settle = (value: Decimal): Decimal =>
  value.precision() > KEPT ? value.toSignificantDigits(KEPT) : value

/** a + b, where two cut quotients that cancel each other leave nothing. */
export function add(a: Decimal, b: Decimal): Decimal {
  const sum = a.plus(b)
  const cut = Math.max(a.precision(), b.precision()) > KEPT
  return cut && sum.abs().lt(a.abs().times(`1e-${KEPT}`)) ? new Decimal(0) : sum
}

export const total = (values: Decimal[]): Decimal =>
  values.reduce(add, new Decimal(0))

/** Whole units of 10^-digits: digits 2 is cents, -1 tens, -3 thousands. */
export const toDigits = (
  value: Decimal,
  digits: number,
  rounding: DecimalJs.Rounding,
): Decimal =>
  digits < 0
    ? settle(value).toNearest(new Decimal(10).pow(-digits), rounding)
    : settle(value).toDecimalPlaces(digits, rounding)
