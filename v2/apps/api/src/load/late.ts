/** Something that many wait for was not done in time. Nothing is wrong with what they asked, and it can succeed later. */
export class LateError extends Error {
  override readonly name = 'LateError';
}
