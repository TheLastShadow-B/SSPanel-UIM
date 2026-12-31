import type { Unit } from '../connection/database.ts';

/** A setting holds something that it cannot hold. Names the setting and what is expected, never the value. */
export class SettingError extends Error {
  override readonly name = 'SettingError';
  readonly setting: string;

  constructor(setting: string, expected: string) {
    super(`the setting ${setting} ${expected}`);
    this.setting = setting;
  }
}

/** Is told about a number that does not fit. The error names the setting, and not the value. */
export type OnMisfit = (misfit: SettingError) => void;

function parseList(text: string): readonly string[] | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(value)) return undefined;
  const items = value.flatMap((item: unknown) =>
    typeof item === 'string' || Number.isSafeInteger(item) ? [String(item)] : [],
  );
  return items.length === value.length ? items : undefined;
}

/**
 * The settings that were asked for, as they were at that moment. The caller says of which type each one is, and
 * what counts when the table has no such row.
 *
 * An empty text is what the old panel stores for a field that was left empty, and it reads it as no, 0, '' or an
 * empty list. So it means the same here.
 */
export class Settings<Name extends string> {
  readonly #texts: ReadonlyMap<string, string>;
  readonly #onMisfit: OnMisfit | undefined;

  constructor(texts: ReadonlyMap<string, string>, onMisfit?: OnMisfit) {
    this.#texts = texts;
    this.#onMisfit = onMisfit;
  }

  /** Every text but 0 and an empty one is yes, as in the old panel. */
  yesOrNo(name: Name, otherwise: boolean): boolean {
    const text = this.#texts.get(name);
    return text === undefined ? otherwise : text !== '0' && text !== '';
  }

  /**
   * A whole number. For one with decimals, such as a price, read the text. One that does not fit is an error, or the
   * caller's default when `readSettings` was told whom to tell.
   */
  number(
    name: Name,
    otherwise: number,
    {
      min = Number.MIN_SAFE_INTEGER,
      max = Number.MAX_SAFE_INTEGER,
    }: { readonly min?: number; readonly max?: number } = {},
  ): number {
    const text = this.#texts.get(name);
    if (text === undefined) return otherwise;
    const value = /^-?\d+$/.test(text) ? Number(text) : text === '' ? 0 : Number.NaN;
    if (value >= min && value <= max) return value;
    const misfit = new SettingError(name, `must be a whole number from ${min} to ${max}`);
    if (!this.#onMisfit) throw misfit;
    this.#onMisfit(misfit);
    return otherwise;
  }

  text(name: Name, otherwise: string): string {
    return this.#texts.get(name) ?? otherwise;
  }

  /** The table holds a list as JSON. Numbers in it are given as text. */
  list(name: Name, otherwise: readonly string[]): readonly string[] {
    const text = this.#texts.get(name);
    if (text === undefined) return otherwise;
    const items = text === '' ? [] : parseList(text);
    if (items) return items;
    throw new SettingError(name, 'must be a JSON list of texts');
  }
}

/**
 * Reads settings from the table `config`, all of them with one query. Nothing is kept: ask in each request, and a
 * change counts at once. Never log what comes back, because some settings are secrets.
 */
export async function readSettings<const Name extends string>(
  db: Unit,
  names: readonly Name[],
  { onMisfit }: { readonly onMisfit?: OnMisfit } = {},
): Promise<Settings<Name>> {
  const rows = await db
    .selectFrom('config')
    .select(['item', 'value'])
    .where('item', 'in', names)
    .orderBy('id')
    .execute();
  const texts = new Map<string, string>();
  // the table can hold a name twice; the first row counts, as in the old panel
  for (const { item, value } of rows) if (!texts.has(item)) texts.set(item, value);
  return new Settings(texts, onMisfit);
}
