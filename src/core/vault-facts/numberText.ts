import * as calculationText from './calculationText'
import { Decimal, settle } from './decimal'

/** A number without the traces of binary arithmetic; whole numbers keep all of their digits. */
const plain = (value: number): number =>
  Number.isFinite(value) && !Number.isInteger(value)
    ? Number(value.toPrecision(15))
    : value

/** More digits than an amount times a rate has; only a quotient, a root or a power has them. */
const ENDLESS = 25

/** All digits of an amount. A quotient that does not end is cut to 15 digits, or 10 decimals of a large number. */
export function formatNumber(input: Decimal | number): string {
  const value = settle(
    typeof input === 'number' ? new Decimal(plain(input)) : input,
  )
  const size = value.abs()
  if (size.gte(1e40) || (size.lt(1e-15) && !value.isZero()))
    return `${value.toSignificantDigits(15).toExponential()}${size.gte(1e40) ? calculationText.precisionLimit() : calculationText.displayValue(0)}`
  const text = (
    value.precision() < ENDLESS
      ? value
      : size.gte(1e5)
        ? value.toDecimalPlaces(10)
        : value.toSignificantDigits(15)
  ).toFixed()
  // An amount with no more than two decimals is already what a document shows.
  const short = value.toDecimalPlaces(2).toFixed()
  return short === text ? text : `${text}${calculationText.displayValue(short)}`
}
