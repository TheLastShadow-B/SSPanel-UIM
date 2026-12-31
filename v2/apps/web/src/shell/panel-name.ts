/** The panel's name, which the server writes into the page. */
export const panelName = (): string =>
  document.querySelector<HTMLMetaElement>('meta[name="panel-name"]')?.content ?? '';
