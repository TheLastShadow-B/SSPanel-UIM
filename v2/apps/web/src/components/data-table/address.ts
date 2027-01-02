/** What is chosen in a list: the search, the order and the filters. It lives in the address of the page. */
export interface ListState {
  readonly search: string;
  readonly sort: { readonly column: string; readonly descending: boolean } | null;
  readonly filters: Readonly<Record<string, readonly string[]>>;
}

export const emptyList: ListState = { search: '', sort: null, filters: {} };

/**
 * What a filter takes: one of these values, or whatever passes this test. The test is for values that only the rows
 * know, such as the countries in a list: an address is read before the rows are there, and one that was kept for a
 * country that nobody is in today has to say so instead of showing everything.
 */
export type Accepted = readonly string[] | ((value: string) => boolean);

/** What a list accepts from an address. Anybody can write an address, so nothing else gets through. */
export interface ListRules {
  readonly sortable: readonly string[];
  readonly filters: Readonly<Record<string, Accepted>>;
}

/** The part of an address that belongs to the list: `q=hk&sort=-users&state=offline,late`. */
export type ListAddress = Readonly<Record<string, string | undefined>>;

const maxSearch = 100;
/** More than anybody chooses by hand. */
const maxChosen = 50;

const chosenFrom = (text: string, accepted: Accepted): readonly string[] => {
  const wanted = new Set(text.split(','));
  if (typeof accepted === 'function') return [...wanted].filter((value) => accepted(value)).slice(0, maxChosen);
  return accepted.filter((value) => wanted.has(value));
};

export function readAddress(address: Readonly<Record<string, unknown>>, rules: ListRules): ListState {
  const text = (name: string): string => {
    const value = address[name];
    return typeof value === 'string' ? value : '';
  };
  const sort = text('sort');
  const column = sort.replace(/^-/, '');
  const filters: Record<string, readonly string[]> = {};
  for (const [name, accepted] of Object.entries(rules.filters)) {
    const chosen = chosenFrom(text(name), accepted);
    if (chosen.length > 0) filters[name] = chosen;
  }
  return {
    search: text('q').slice(0, maxSearch),
    sort: rules.sortable.includes(column) ? { column, descending: sort.startsWith('-') } : null,
    filters,
  };
}

/** The other way round. What is not chosen is undefined, so that it leaves the address. */
export function writeAddress(list: ListState, rules: ListRules): ListAddress {
  const address: Record<string, string | undefined> = {
    q: list.search === '' ? undefined : list.search.slice(0, maxSearch),
    sort: list.sort ? `${list.sort.descending ? '-' : ''}${list.sort.column}` : undefined,
  };
  for (const name of Object.keys(rules.filters)) {
    const chosen = list.filters[name] ?? [];
    address[name] = chosen.length > 0 ? chosen.join(',') : undefined;
  }
  return address;
}

export const isFiltered = (list: ListState): boolean =>
  list.search.trim() !== '' || Object.values(list.filters).some((chosen) => chosen.length > 0);

const canonical = ({ search, sort, filters }: ListState): string =>
  JSON.stringify([
    search,
    sort && [sort.column, sort.descending],
    Object.entries(filters)
      .filter(([, chosen]) => chosen.length > 0)
      .map(([name, chosen]) => [name, ...chosen.toSorted()])
      .sort(([a = ''], [b = '']) => a.localeCompare(b)),
  ]);

/** Whether two lists have the same things chosen, in whatever order they were chosen. */
export const sameList = (a: ListState, b: ListState): boolean => a === b || canonical(a) === canonical(b);
