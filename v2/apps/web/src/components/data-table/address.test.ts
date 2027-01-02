import { describe, expect, it } from 'vitest';
import { emptyList, isFiltered, readAddress, writeAddress, type ListState } from './address.ts';

const rules = { sortable: ['name', 'users'], filters: { state: ['online', 'late', 'offline'], country: ['hk'] } };

describe('the address of a list', () => {
  it('comes back as it was written', () => {
    const list: ListState = {
      search: 'HK 01 & more, 香港',
      sort: { column: 'users', descending: true },
      filters: { state: ['late', 'offline'] },
    };
    const address = writeAddress(list, rules);
    expect(address).toEqual({ q: 'HK 01 & more, 香港', sort: '-users', state: 'late,offline', country: undefined });
    expect(readAddress(address, rules)).toEqual(list);
  });

  it('leaves nothing in the address when nothing is chosen', () => {
    expect(Object.values(writeAddress(emptyList, rules)).every((value) => value === undefined)).toBe(true);
  });

  it('drops what the list does not know', () => {
    const list = readAddress({ q: 7, sort: '-password', state: 'offline,<b>,constructor', other: 'x' }, rules);
    expect(list).toEqual({ search: '', sort: null, filters: { state: ['offline'] } });
    expect(readAddress({ q: 'x'.repeat(5000) }, rules).search).toHaveLength(100);
  });

  it('keeps a value that no row has now, when its form is right', () => {
    const open = { sortable: [], filters: { country: (value: string) => /^[A-Z]{2}$/.test(value) } };
    const list = readAddress({ country: 'FR,<b>,HK,,FR,fr' }, open);
    expect(list.filters).toEqual({ country: ['FR', 'HK'] });
    expect(writeAddress(list, open)).toMatchObject({ country: 'FR,HK' });
    expect(readAddress({ country: '<b>' }, open).filters).toEqual({});
  });

  it('knows whether something is hidden', () => {
    expect(isFiltered(emptyList)).toBe(false);
    expect(isFiltered({ ...emptyList, search: '  ' })).toBe(false);
    expect(isFiltered({ ...emptyList, filters: { state: ['late'] } })).toBe(true);
  });
});
