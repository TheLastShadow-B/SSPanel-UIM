/** Hosts that appear in the text of libraries but are never asked for anything. Each with what it is. */
const onlyText: ReadonlyMap<string, string> = new Map([
  ['www.w3.org', 'names of XML formats such as SVG'],
  ['react.dev', 'the address in a message of React'],
  ['base-ui.com', 'the address in a message of Base UI'],
  ['tailwindcss.com', 'the licence line at the top of the styles'],
]);

/**
 * Finds addresses of other servers in a built file. The panel serves everything itself, so there must be none.
 * Only the host is looked at: the file may hold it in any form, from an attribute to a string in a script.
 */
export function outsideAddresses(text: string): string[] {
  const found = new Set<string>();
  // an address with a scheme, or one that begins with two slashes right after a quote, a bracket or "="
  for (const match of text.matchAll(/(?:\b(?:https?|wss?):\/\/|(?<=["'`(=])\/\/)([a-z0-9.-]+\.[a-z]{2,})/gi)) {
    const host = (match[1] ?? '').toLowerCase();
    if (!onlyText.has(host)) found.add(host);
  }
  return [...found].sort();
}
