const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The time in a request id, which is a ULID: 10 characters of time, 16 random ones. */
export function timeOfRequest(id: string): Date {
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) throw new Error('the answer has no request id');
  let time = 0;
  for (const character of id.slice(0, 10)) time = time * 32 + alphabet.indexOf(character);
  return new Date(time);
}
