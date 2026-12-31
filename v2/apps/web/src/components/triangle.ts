export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The parts of a DOMRect that matter here. */
export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** On which side of the line from a to b the point lies. */
const side = (point: Point, a: Point, b: Point): number =>
  (point.x - b.x) * (a.y - b.y) - (a.x - b.x) * (point.y - b.y);

/**
 * Whether the pointer, coming from "from", is on its way to the box: inside the triangle between where it was and the
 * top and bottom corners of the edge that faces it. Positions are whole pixels, so the tip lies a little further back;
 * a slow diagonal would otherwise leave the triangle at every step that happens to go straight down.
 */
export function isHeadingFor(point: Point, from: Point, box: Box): boolean {
  const toTheRight = from.x <= (box.left + box.right) / 2;
  const tip = { x: from.x + (toTheRight ? -2 : 2), y: from.y };
  const edge = toTheRight ? box.left : box.right;
  const top = { x: edge, y: box.top };
  const bottom = { x: edge, y: box.bottom };
  const signs = [side(point, tip, top), side(point, top, bottom), side(point, bottom, tip)];
  return signs.every((sign) => sign >= 0) || signs.every((sign) => sign <= 0);
}
