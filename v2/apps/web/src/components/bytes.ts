const gigabyte = 1024 ** 3;

/**
 * An amount of traffic, the one way the panel writes it: in GB, and from 1024 GB on in TB. Always two digits, so that
 * the numbers of a column line up. Something that is there never looks like nothing.
 */
export function amountOf(bytes: number): string {
  const gigabytes = bytes / gigabyte;
  if (bytes > 0 && gigabytes < 0.005) return '< 0.01 GB';
  // what would be rounded to 1024.00 GB is 1.00 TB
  return gigabytes < 1023.995 ? `${gigabytes.toFixed(2)} GB` : `${(gigabytes / 1024).toFixed(2)} TB`;
}
