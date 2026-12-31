/** How a cookie of the panel is written. */
export interface PanelCookie {
  readonly name: string;
  /** The header that hands it out. Without `seconds` it goes away with the browser. */
  set(value: string, seconds?: number): string;
  /** The header that takes it away. */
  remove(): string;
}

export interface PanelCookies {
  /** Holds the token of the session and nothing else. */
  readonly session: PanelCookie;
  /** Says to which accounts this browser has signed in before. See `known-browser.ts`. */
  readonly known: PanelCookie;
}

function cookies(prefix: string, secure: boolean): PanelCookies {
  const how = `Path=/; ${secure ? 'Secure; ' : ''}HttpOnly; SameSite=Lax`;
  const cookie = (name: string): PanelCookie => ({
    name: prefix + name,
    // never a date: the clock of a local copy is not the one of the browser
    set: (value, seconds) => `${prefix}${name}=${value}; ${seconds === undefined ? '' : `Max-Age=${seconds}; `}${how}`,
    remove: () => `${prefix}${name}=; Max-Age=0; ${how}`,
  });
  return { session: cookie('session'), known: cookie('known') };
}

/** A browser takes a cookie whose name begins like this only from the panel itself, never from a neighbour of its domain. */
export const secureCookies = cookies('__Host-', true);
/** For the local copy: a browser keeps no secure cookie for an address with http. */
const plainCookies = cookies('', false);

export const cookiesFor = (baseUrl: string): PanelCookies =>
  baseUrl.startsWith('https://') ? secureCookies : plainCookies;
