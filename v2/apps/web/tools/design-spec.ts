/**
 * What the check web-design permits: the values of Design.md, and the exceptions. The same values stand in
 * src/theme.css, which makes them; here they are what the browser must have computed. Change both together.
 */
export interface Spec {
  readonly font: string;
  readonly sizes: readonly number[];
  readonly weights: readonly number[];
  /** From this size on it is a heading or the key figure, and has one of these weights. */
  readonly heading: { readonly size: number; readonly weights: readonly number[] };
  readonly grid: number;
  readonly radius: { readonly least: number; readonly most: number };
  readonly icon: { readonly glyph: number; readonly frame: number; readonly stroke: number };
  readonly colours: Readonly<
    Record<'light' | 'dark', { readonly text: readonly string[]; readonly accent: string; readonly offline: string }>
  >;
  /** What is offline. It has the colour for that, and nothing else has. */
  readonly offline: string;
  /** The largest part of the picture that may be in colour, on the pages that are looked at for it. */
  readonly inColour: number;
  /** What floats above the page. Only this has a shadow, and it is a layer of its own. */
  readonly floating: readonly string[];
  /** What somebody works with. It has a surface of its own without being a box around content. */
  readonly controls: readonly string[];
  readonly exceptions: readonly Exception[];
}

export interface Exception {
  readonly selector: string;
  /** As the check names it. */
  readonly property: string;
  readonly reason: string;
}

export const spec: Spec = {
  font: 'Geist',
  sizes: [14, 16, 18],
  weights: [400, 500, 600, 700],
  heading: { size: 18, weights: [600, 700] },
  grid: 4,
  radius: { least: 8, most: 40 },
  icon: { glyph: 18, frame: 24, stroke: 1.5 },
  colours: {
    // main text, second text, the accent, and text on the accent
    light: { text: ['#181818', '#6a6a6a', '#2c5fa8', '#ffffff'], accent: '#2c5fa8', offline: '#b3261e' },
    dark: { text: ['#f2f2f2', '#a3a3a3', '#8db1e6', '#181818'], accent: '#8db1e6', offline: '#f28b82' },
  },
  offline: '[data-slot="state"][data-look="down"]',
  inColour: 0.1,
  floating: [
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[role="menu"]',
    '[data-slot="select-content"]',
    '[data-sonner-toast]',
    // the menu of a phone, and what can be done with the chosen rows
    'nav.fixed',
    '[role="group"].sticky',
  ],
  controls: [
    'button',
    'a',
    'input',
    'textarea',
    '[role="checkbox"]',
    '[role="combobox"]',
    '[role="meter"] *',
    '[role^="menuitem"]',
    '[role="option"]',
    '[role="tab"]',
  ],
  exceptions: [],
};
