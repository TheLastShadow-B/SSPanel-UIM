/**
 * What the check web-design asks the browser. These functions run in the page, so each stands by itself: nothing from
 * outside of it is there. They look at what was computed and drawn, not at the classes that were written.
 */
import type { Spec } from './design-spec.ts';

export interface Fault {
  /** Which element, in words that lead to it. */
  readonly element: string;
  readonly property: string;
  readonly value: string;
}

interface Question {
  readonly spec: Spec;
  readonly scheme: 'light' | 'dark';
  readonly width: number;
  /** A page as the operator or a customer sees it, not a collection of parts: it has one main action. */
  readonly main: boolean;
}

/** Every rule about how things look and where they stand. */
export function measure({ spec, scheme, width, main }: Question): Fault[] {
  const faults = new Map<string, Fault>();
  const permitted = spec.colours[scheme];

  const nameOf = (element: Element): string => {
    const slot = element.closest('[data-slot], [data-row], [role]');
    const kind = (one: Element): string => {
      const mark = one.getAttribute('data-slot') ?? one.getAttribute('role');
      return one.localName + (mark === null ? '' : `[${mark}]`);
    };
    const text = (element.getAttribute('aria-label') ?? element.textContent).replace(/\s+/g, ' ').trim().slice(0, 24);
    return `${slot && slot !== element ? `${kind(slot)} > ` : ''}${kind(element)}${text ? ` "${text}"` : ''}`;
  };
  const fault = (element: Element, property: string, value: string | number): void => {
    if (spec.exceptions.some((entry) => entry.property === property && element.matches(entry.selector))) return;
    // the same thing in every row of a list is one fault
    const { localName } = element;
    const key = `${localName}|${element.getAttribute('class') ?? ''}|${property}|${value}`;
    if (!faults.has(key)) faults.set(key, { element: nameOf(element), property, value: String(value) });
  };

  // the browser itself turns every way to write a colour into red, green, blue and opacity
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) throw new Error('no canvas');
  const known = new Map<string, readonly number[]>();
  const colourOf = (text: string): readonly number[] => {
    const before = known.get(text);
    if (before) return before;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = text;
    pen.fillRect(0, 0, 1, 1);
    const colour = [...pen.getImageData(0, 0, 1, 1).data];
    known.set(text, colour);
    return colour;
  };
  const near = (a: readonly number[], b: readonly number[], by: number): boolean =>
    [0, 1, 2].every((part) => Math.abs((a[part] ?? 0) - (b[part] ?? 0)) <= by);
  const isClear = (text: string): boolean => colourOf(text)[3] === 0;
  const isNeutral = (text: string): boolean => {
    const [red = 0, green = 0, blue = 0, opacity = 255] = colourOf(text);
    // what is nearly clear is rounded so coarsely that it seems to have a colour
    return Math.max(red, green, blue) - Math.min(red, green, blue) <= Math.ceil(255 / Math.max(opacity, 1));
  };
  const isAccent = (text: string): boolean => near(colourOf(text), colourOf(permitted.accent), 3);

  const isOffline = (element: Element, text: string): boolean =>
    element.closest(spec.offline) !== null && near(colourOf(text), colourOf(permitted.offline), 0);

  const isDrawn = (element: Element): boolean => {
    if (!element.checkVisibility({ visibilityProperty: true })) return false;
    const box = element.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) return false;
    // read out, but not seen
    return !element.closest('.sr-only, [data-base-ui-focus-guard]');
  };
  const ownText = (element: Element): Text[] =>
    [...element.childNodes].filter((node) => node instanceof Text).filter((node) => node.data.trim() !== '');
  const floating = spec.floating.join(', ');
  const controls = spec.controls.join(', ');
  const isPainted = (style: CSSStyleDeclaration): boolean => !isClear(style.backgroundColor);

  const all = [...document.body.querySelectorAll('*')].filter(
    (element): element is HTMLElement | SVGSVGElement =>
      (element instanceof HTMLElement || element instanceof SVGSVGElement) && isDrawn(element),
  );

  const lookOf = (element: Element, style: CSSStyleDeclaration, part = ''): void => {
    const say = (property: string, value: string | number): void => {
      fault(element, part + property, value);
    };
    const family = style.fontFamily.split(',')[0]?.replace(/["']/g, '').trim() ?? '';
    if (family !== spec.font) say('font-family', family);
    const size = parseFloat(style.fontSize);
    if (!spec.sizes.includes(size)) say('font-size', style.fontSize);
    const weight = Number(style.fontWeight);
    if (!spec.weights.includes(weight)) say('font-weight', weight);

    if ((style.backgroundImage + style.maskImage + style.borderImageSource).includes('gradient('))
      say('gradient', style.backgroundImage);
    if (style.textShadow !== 'none') say('text-shadow', style.textShadow);
    // Tailwind writes shadows that are not used as clear ones
    const shadows = style.boxShadow.split(/,(?![^(]*\))/).filter((shadow) => {
      const colour = /(?:rgb|rgba|color|oklab|oklch|lab|lch|hsl)\([^)]*\)/.exec(shadow)?.[0];
      return shadow.trim() !== 'none' && colour !== undefined && !isClear(colour);
    });
    if (shadows.length > 0 && !element.matches(floating)) say('box-shadow', shadows.join(','));
    if (shadows.length > 1) say('box-shadow', `${shadows.length} layers`);

    for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'] as const) {
      const value = style[`border${corner}Radius`];
      const radius = parseFloat(value);
      if (radius !== 0 && (value.includes('%') || radius < spec.radius.least || radius > spec.radius.most)) {
        say('border-radius', value);
        break;
      }
    }

    const sources: [string, string][] = [
      ['background-color', style.backgroundColor],
      ['color', style.color],
    ];
    if (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0)
      sources.push(['outline-color', style.outlineColor]);
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      if (parseFloat(style[`border${side}Width`]) === 0 || style[`border${side}Style`] === 'none') continue;
      const colour = style[`border${side}Color`];
      if (isClear(colour)) continue;
      sources.push(['border-color', colour]);
      // a line between things; what separates them is space
      if (!element.matches(controls)) say('border', `${style[`border${side}Width`]} ${side.toLowerCase()}`);
    }
    for (const [property, colour] of sources) {
      if (isClear(colour) || isNeutral(colour) || isAccent(colour)) continue;
      if (property === 'color' && isOffline(element, colour)) continue;
      say(property, colour);
    }
    if (element.matches(spec.offline) && !isOffline(element, style.color)) say('color of what is offline', style.color);
  };

  const spacing = [
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'row-gap',
    'column-gap',
  ];

  for (const element of all) {
    const style = getComputedStyle(element);
    if (element instanceof SVGSVGElement) {
      const frame = element.parentElement?.matches('[data-slot="icon"]') ? element.parentElement : null;
      if (!frame) {
        fault(element, 'icon', 'a drawing that is not in the frame of an icon');
        continue;
      }
      if (parseFloat(style.width) !== spec.icon.glyph || parseFloat(style.height) !== spec.icon.glyph)
        fault(element, 'icon size', `${style.width} by ${style.height}`);
      const { width: across, height: down } = getComputedStyle(frame);
      if (parseFloat(across) !== spec.icon.frame || parseFloat(down) !== spec.icon.frame)
        fault(frame, 'icon frame', `${across} by ${down}`);
      if (isPainted(getComputedStyle(frame))) fault(frame, 'icon frame', 'it is not clear');
      continue;
    }

    lookOf(element, style);
    for (const part of ['::before', '::after']) {
      const drawn = getComputedStyle(element, part);
      if (drawn.content !== 'none' && drawn.content !== 'normal' && drawn.display !== 'none')
        lookOf(element, drawn, `${part} `);
    }

    // as they were computed; "auto" is no distance that anybody chose
    const computed = element.computedStyleMap();
    for (const property of spacing) {
      const value = computed.get(property);
      if (!(value instanceof CSSUnitValue)) {
        const text = String(value);
        if (value !== undefined && !/^(?:auto|normal|0)$/.test(text)) fault(element, property, text);
        continue;
      }
      if (value.unit !== 'px' || Math.abs(value.value / spec.grid - Math.round(value.value / spec.grid)) > 0.001)
        fault(element, property, String(value));
    }

    // text
    const isField = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
    const texts = ownText(element);
    if (texts.length > 0 || isField) {
      if (
        !(
          isOffline(element, style.color) ||
          permitted.text.some((colour) => near(colourOf(style.color), colourOf(colour), 0))
        ) ||
        !colourOf(style.color)[3]
      )
        fault(element, 'color', style.color);
      if (parseFloat(style.fontSize) >= spec.heading.size && !spec.heading.weights.includes(Number(style.fontWeight)))
        fault(element, 'font-weight of a heading', style.fontWeight);
    }
    if (isField) {
      const hint = getComputedStyle(element, '::placeholder');
      if (element.placeholder && !permitted.text.some((colour) => near(colourOf(hint.color), colourOf(colour), 0)))
        fault(element, '::placeholder color', hint.color);
      const lined = [style.borderTopWidth, style.outlineStyle === 'none' ? '0' : style.outlineWidth].some(
        (line) => parseFloat(line) > 0,
      );
      // the mark of the keyboard is not an outline of the field
      if (
        lined &&
        isPainted(style) &&
        !near(colourOf(style.backgroundColor), colourOf(getComputedStyle(document.body).backgroundColor), 0) &&
        !element.matches(':focus-visible')
      )
        fault(element, 'field', 'both a fill and an outline');
    }
    if (texts.length > 0) {
      const cuts = /hidden|clip/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
      if (cuts && style.textOverflow !== 'ellipsis')
        fault(element, 'text is cut off', element.textContent.slice(0, 40));
      if (/hidden|clip/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 4)
        fault(element, 'text is cut off at the bottom', element.textContent.slice(0, 40));
    }

    // boxes and lines
    if (isPainted(style)) {
      const { width: across, height: down } = element.getBoundingClientRect();
      if (Math.min(across, down) <= 2) fault(element, 'line', `${across} by ${down}`);
      const isBox = (one: Element): boolean =>
        !one.matches(`${controls}, ${floating}, tr *, header, html, body, [data-slot="skeleton"]`) &&
        !one.closest('[role="presentation"]') &&
        isPainted(getComputedStyle(one)) &&
        parseFloat(getComputedStyle(one).borderTopLeftRadius) > 0;
      if (isBox(element)) {
        for (let around = element.parentElement; around; around = around.parentElement) {
          if (isBox(around)) {
            fault(element, 'box', `inside another box, ${nameOf(around)}`);
            break;
          }
        }
      }
    }
    if (element.matches('hr, [role="separator"]')) fault(element, 'line', 'a divider');
    if (/auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1)
      fault(element, 'scrolls sideways', `${element.scrollWidth} px in ${element.clientWidth} px`);
  }

  const mains = all.filter((element) => element.matches('button, a') && isPainted(getComputedStyle(element)));
  const inColour = mains.filter((element) => isAccent(getComputedStyle(element).backgroundColor));
  const [, second] = inColour;
  if (main && second) fault(second, 'main action', `one of ${inColour.length} in this view`);

  const page = document.documentElement;
  if (page.scrollWidth > width) fault(page, 'scrolls sideways', `${page.scrollWidth} px in ${width} px`);

  // Where things stand. What is measured is the text itself, not the box around it.
  interface Piece {
    readonly element: Element;
    readonly box: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
    readonly layer: Element;
  }
  const layerOf = (element: Element): Element => {
    for (let one: Element | null = element; one; one = one.parentElement) {
      if (one.matches(floating) || /fixed|sticky/.test(getComputedStyle(one).position)) return one;
    }
    return document.body;
  };
  const pieces: Piece[] = [];
  for (const element of all) {
    if (element instanceof SVGSVGElement) continue;
    const layer = layerOf(element);
    if (element.matches('[data-slot="icon"]')) {
      // the drawing, not its clear frame
      const drawing = element.firstElementChild;
      if (drawing) pieces.push({ element, box: drawing.getBoundingClientRect(), layer });
    } else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const box = element.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(element);
      const inside = { left: box.left + parseFloat(paddingLeft), right: box.right - parseFloat(paddingRight) };
      pieces.push({ element, box: { ...inside, top: box.top, bottom: box.bottom }, layer });
    } else {
      for (const text of ownText(element)) {
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const line of range.getClientRects()) {
          let { left, right } = line;
          // what an ellipsis stands for is not drawn
          for (let one: Element | null = element; one && one !== layer; one = one.parentElement) {
            if (!/hidden|clip/.test(getComputedStyle(one).overflowX)) continue;
            const edge = one.getBoundingClientRect();
            left = Math.max(left, edge.left);
            right = Math.min(right, edge.right);
          }
          if (right - left > 1)
            pieces.push({ element, box: { left, right, top: line.top, bottom: line.bottom }, layer });
        }
      }
    }
  }
  for (const [index, one] of pieces.entries()) {
    for (const other of pieces.slice(index + 1)) {
      if (one.layer !== other.layer || one.element === other.element) continue;
      const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
      const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
      // lines of text stand close: the room above and below the letters may touch
      if (across > 1 && down > 4) fault(one.element, 'lies over', `${nameOf(other.element)}, by ${across} px`);
    }
  }

  const inside = (box: Piece['box'], around: Piece['box'], scrolls: boolean): boolean =>
    box.left >= around.left - 1 &&
    box.right <= around.right + 1 &&
    (scrolls || (box.top >= around.top - 1 && box.bottom <= around.bottom + 1));
  /** Everything with an edge of its own, or with words in it, stays within the next surface around it. */
  const stays = (element: Element, box: Piece['box'], from: Element | null): void => {
    let scrolls = false;
    for (let around = from; around; around = around.parentElement) {
      const style = getComputedStyle(around);
      if (/auto|scroll/.test(style.overflowY)) scrolls = true;
      if (getComputedStyle(element).position === 'fixed') break;
      if (around === document.body || (!isPainted(style) && style.boxShadow === 'none')) continue;
      if (around.localName === 'td' || around.localName === 'th') continue;
      if (!inside(box, around.getBoundingClientRect(), scrolls)) fault(element, 'runs out of', nameOf(around));
      return;
    }
    if (box.left < -1 || box.right > width + 1) fault(element, 'runs out of', 'the window');
  };
  for (const { element, box } of pieces) stays(element, box, element);
  for (const element of all) {
    if (element instanceof HTMLElement && isPainted(getComputedStyle(element)) && !element.matches('td, th'))
      stays(element, element.getBoundingClientRect(), element.parentElement);
  }

  if (![...document.fonts].some((face) => face.family.replace(/["']/g, '') === spec.font && face.status === 'loaded'))
    fault(document.body, 'font-family', `${spec.font} was not loaded`);
  return [...faults.values()];
}

/**
 * How thick the lines of each icon are as they are drawn. An icon can be a line or the outline of one, so the numbers
 * in it say little: each is drawn large, and measured across. The middle value of all points is the stroke.
 */
export function strokes({ glyph, stroke }: { glyph: number; stroke: number }): Fault[] {
  const scale = 16;
  const size = 24 * scale;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) throw new Error('no canvas');
  const seen = new Set<string>();
  const faults: Fault[] = [];
  for (const drawing of document.querySelectorAll<SVGSVGElement>('[data-slot="icon"] > svg')) {
    if (seen.has(drawing.innerHTML)) continue;
    seen.add(drawing.innerHTML);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, size, size);
    pen.scale(scale, scale);
    for (const shape of drawing.querySelectorAll<SVGGeometryElement>(
      'path, circle, rect, line, ellipse, polyline, polygon',
    )) {
      const style = getComputedStyle(shape);
      let path = new Path2D();
      if (shape.closest('defs, clipPath, mask')) continue;
      const part = (name: string): number => Number(shape.getAttribute(name) ?? 0);
      if (shape.localName === 'path') path = new Path2D(shape.getAttribute('d') ?? '');
      else if (shape.localName === 'circle') path.arc(part('cx'), part('cy'), part('r'), 0, 2 * Math.PI);
      else if (shape.localName === 'rect')
        path.roundRect(part('x'), part('y'), part('width'), part('height'), part('rx'));
      else if (shape.localName === 'line') {
        path.moveTo(part('x1'), part('y1'));
        path.lineTo(part('x2'), part('y2'));
      } else if (shape.localName === 'polyline' || shape.localName === 'polygon') {
        path = new Path2D(`M${shape.getAttribute('points') ?? ''}${shape.localName === 'polygon' ? 'Z' : ''}`);
      } else {
        path.ellipse(part('cx'), part('cy'), part('rx'), part('ry'), 0, 0, 2 * Math.PI);
      }
      if (style.fill !== 'none') pen.fill(path, style.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
      if (style.stroke !== 'none') {
        pen.lineWidth = parseFloat(style.strokeWidth);
        pen.lineCap = style.strokeLinecap === 'round' ? 'round' : style.strokeLinecap === 'square' ? 'square' : 'butt';
        pen.lineJoin = style.strokeLinejoin === 'round' ? 'round' : 'miter';
        pen.stroke(path);
      }
    }
    const { data } = pen.getImageData(0, 0, size, size);
    const inked = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < size && y < size && (data[(y * size + x) * 4 + 3] ?? 0) > 127;
    const widths: number[] = [];
    const ways = [
      [1, 0],
      [0, 1],
      [1, 1],
      [1, -1],
      [2, 1],
      [1, 2],
      [2, -1],
      [1, -2],
    ] as const;
    for (let y = 0; y < size; y += 3) {
      for (let x = 0; x < size; x += 3) {
        if (!inked(x, y)) continue;
        let least = Infinity;
        for (const [across, down] of ways) {
          let steps = 1;
          while (steps < size && inked(x + across * steps, y + down * steps)) steps++;
          let back = 1;
          while (back < size && inked(x - across * back, y - down * back)) back++;
          least = Math.min(least, (steps + back - 1) * Math.hypot(across, down));
        }
        widths.push(least);
      }
    }
    widths.sort((a, b) => a - b);
    const drawn = ((widths[Math.floor(widths.length / 2)] ?? 0) / scale) * (glyph / 24);
    if (Math.abs(drawn - stroke) > 0.15) {
      const near = (drawing.closest('button, a, li, [role]')?.textContent ?? '').replace(/\s+/g, ' ').trim();
      faults.push({ element: `icon near "${near.slice(0, 24)}"`, property: 'stroke', value: `${drawn.toFixed(2)} px` });
    }
  }
  return faults;
}

/** What can be pressed or typed in, and whether the keyboard gets there and sees where it is. */
export function outOfReach({ hovers }: { hovers: boolean }): Fault[] {
  const faults = new Map<string, Fault>();
  const selector =
    'button, a[href], input, textarea, select, [role="button"], [role="checkbox"], [role="combobox"], [role="tab"], [role^="menuitem"], [role="option"]';
  const say = (element: Element, value: string): void => {
    const name = (element.getAttribute('aria-label') ?? element.textContent).replace(/\s+/g, ' ').trim().slice(0, 32);
    const mark = element.getAttribute('data-slot') ?? element.getAttribute('role');
    const key = `${element.className} ${value}`;
    if (!faults.has(key))
      faults.set(key, {
        element: `${element.localName}${mark === null ? '' : `[${mark}]`} "${name}"`,
        property: 'reach',
        value,
      });
  };
  const seen = (element: Element): boolean => {
    for (let one: Element | null = element; one; one = one.parentElement) {
      if (Number(getComputedStyle(one).opacity) < 0.9) return false;
    }
    return getComputedStyle(element).visibility === 'visible';
  };
  // a window that is open keeps the rest of the page to itself
  const top = [
    ...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'),
  ].at(-1);
  const scope = top ?? document.body;
  const had = document.activeElement;
  const kinds = new Set<string>();
  for (const element of scope.querySelectorAll<HTMLElement>(selector)) {
    if (element.closest('[aria-hidden="true"], [inert]') || element.matches(':disabled, [data-disabled]')) continue;
    // Base UI keeps a real field beside the box it draws
    if (element.localName === 'input' && element.tabIndex === -1 && element.closest('[aria-hidden], .sr-only'))
      continue;
    if (element.localName === 'input' && element.getBoundingClientRect().width <= 1) continue;
    // for another width of the window
    if (!element.checkVisibility({ visibilityProperty: true })) continue;
    if (!hovers && !seen(element)) {
      say(element, 'not seen, on a device where nothing can rest on it');
      continue;
    }
    // one of the same kind is enough: rows repeat
    const kind = `${element.className}|${element.getAttribute('role') ?? ''}|${element.dataset['control'] ?? ''}|${element.tabIndex}`;
    if (kinds.has(kind)) continue;
    kinds.add(kind);
    if (element.tabIndex < 0) {
      // the arrow keys lead there, from the one of its kind that Tab reaches
      const { control } = element.dataset;
      const group = element.closest('[role="tablist"], [role="menu"], [role="listbox"], [role="radiogroup"]');
      const others =
        control !== undefined
          ? [...scope.querySelectorAll<HTMLElement>(`[data-control="${control}"]`)]
          : [
              ...(group?.querySelectorAll<HTMLElement>('[role]') ?? []),
              ...(group instanceof HTMLElement ? [group] : []),
            ];
      if (!others.some((other) => other.tabIndex === 0 || other === had || other.matches('[role="menu"]')))
        say(element, 'no key leads there');
      continue;
    }
    // it may have the keyboard since the window opened, by a finger and so without a mark
    if (document.activeElement === element) element.blur();
    element.focus({ focusVisible: true, preventScroll: true });
    // a frame of its own for the page to react is not needed: what is seen follows from styles alone
    for (const running of document.getAnimations()) {
      if (running instanceof CSSTransition) running.finish();
    }
    if (document.activeElement !== element) say(element, 'it does not take the keyboard');
    else if (!seen(element)) say(element, 'it is not seen when the keyboard is on it');
    else if (getComputedStyle(element).outlineStyle === 'none' && !element.matches('[data-highlighted]'))
      say(element, 'nothing marks it when the keyboard is on it');
  }
  const isPointer = (one: Element | null): boolean => one !== null && getComputedStyle(one).cursor === 'pointer';
  // what reacts to a click must hold, or be, something for the keyboard
  for (const element of scope.querySelectorAll('*')) {
    // it goes on to what is inside
    if (!isPointer(element) || isPointer(element.parentElement) || element.closest('label')) continue;
    if (!element.closest(selector) && !element.querySelector(selector)) say(element, 'only for a pointer');
  }
  if (had instanceof HTMLElement) had.focus({ preventScroll: true });
  return [...faults.values()];
}

/** Marks every control that is there now, so that one that appears later can be told. */
export function controlsNow({ onlyNew }: { onlyNew: boolean }): string[] {
  const appeared: string[] = [];
  for (const element of document.querySelectorAll<HTMLElement>('button, a[href], input, [role="button"]')) {
    if (!element.checkVisibility({ visibilityProperty: true }) || element.dataset['known'] !== undefined) continue;
    element.dataset['known'] = '';
    if (onlyNew) appeared.push(element.getAttribute('aria-label') ?? element.textContent);
  }
  return appeared;
}

/** The part of a picture that is not black, white or grey. */
export async function partInColour(picture: string): Promise<number> {
  const bytes = Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('no canvas');
  pen.drawImage(bitmap, 0, 0);
  const { data } = pen.getImageData(0, 0, bitmap.width, bitmap.height);
  let coloured = 0;
  for (let at = 0; at < data.length; at += 4) {
    const [red = 0, green = 0, blue = 0] = [data[at], data[at + 1], data[at + 2]];
    if (Math.max(red, green, blue) - Math.min(red, green, blue) > 8) coloured++;
  }
  return coloured / (bitmap.width * bitmap.height);
}
