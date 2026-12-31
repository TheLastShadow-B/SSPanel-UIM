/** How the cookie of the session is written. Its value is the token and nothing else. */
export interface SessionCookie {
  readonly name: string;
  /** The header that hands it out. Without `seconds` it goes away with the browser. */
  set(token: string, seconds?: number): string;
  /** The header that takes it away. */
  remove(): string;
}

function cookie(name: string, secure: boolean): SessionCookie {
  const how = `Path=/; ${secure ? 'Secure; ' : ''}HttpOnly; SameSite=Lax`;
  return {
    name,
    set: (token, seconds) => `${name}=${token}; ${seconds === undefined ? '' : `Max-Age=${seconds}; `}${how}`,
    remove: () => `${name}=; Max-Age=0; ${how}`,
  };
}

/** A browser takes a cookie whose name begins like this only from the panel itself, never from a neighbour of its domain. */
export const secureCookie = cookie('__Host-session', true);
/** For the local copy: a browser keeps no secure cookie for an address with http. */
const plainCookie = cookie('session', false);

export const cookieFor = (baseUrl: string): SessionCookie =>
  baseUrl.startsWith('https://') ? secureCookie : plainCookie;
