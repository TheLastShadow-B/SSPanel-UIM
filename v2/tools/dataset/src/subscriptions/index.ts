import type { Dataset } from '@panel/db/tools';
import { ordinaryCustomer } from '../customers.ts';
import { Random } from '../random.ts';
import { settings } from '../settings.ts';
import { table, type Row } from '../table.ts';
import { linkOfNobody, people, tokenOf } from './people.ts';
import { customerOf, nodesOf } from './theme.ts';
import { themes } from './themes.ts';

/** As high as a theme can have nodes. The nodes of group 0 are higher, so that no theme has them by chance. */
const level = '100';
const customer = (number: number, theme: number, remark: string): Row<'user'> => ({
  ...ordinaryCustomer(number),
  class: level,
  node_group: String(theme),
  remark,
});

export const themesOf = (seed: number): ReturnType<typeof themes> => themes(new Random(seed, 'subscriptions/themes'));
export const peopleOf = (seed: number): ReturnType<typeof people> => people(new Random(seed, 'subscriptions/people'));

/** The tables of the dataset that the recordings of /sub start from; all others are empty. */
export function subscriptionTables(seed: number): Dataset['tables'] {
  const customers = [
    ...themesOf(seed).map((theme) => ({
      ...customer(customerOf(theme), theme.number, `${theme.name}: ${theme.about}`),
      ...theme.customer,
    })),
    ...peopleOf(seed).map(({ number, theme, note, values }) => ({ ...customer(number, theme, note), ...values })),
  ];
  const owners = [...customers.map(({ id }) => Number(id)), linkOfNobody];
  return [
    table('config', settings()),
    table(
      'link',
      owners.map((owner, index) => ({ id: String(index + 1), token: tokenOf(owner), userid: String(owner) })),
    ),
    table('node', themesOf(seed).flatMap(nodesOf)),
    table('user', customers),
  ];
}
