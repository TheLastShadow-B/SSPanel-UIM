/** From here on a float has no digits behind the point. */
const wholeFrom = 1e16;

/**
 * Rounds to so many digits behind the point; a half goes away from zero. A float is seldom exactly the number that was
 * meant: 1.005 is a little less than that. So what counts is whether it is the float nearest to the half, and 1.005
 * becomes 1.01. PHP has done it this way since 8.4 (_php_math_round), and the traffic rates and the probe results of
 * the nodes have to come out the same.
 */
export function roundTo(value: number, places: number): number {
  if (!Number.isFinite(value)) return value;
  const unit = 10 ** places;
  const size = Math.abs(value);
  let whole = Math.floor(size * unit);
  // the product can fall just below a whole number
  if ((whole + 1) / unit === size) whole += 1;
  if (whole >= wholeFrom) return value;
  if (size >= (whole + 0.5) / unit) whole += 1;
  return Math.sign(value) * (whole / unit);
}
