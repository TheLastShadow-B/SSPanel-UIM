import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { baselineVersion } from '@panel/db/tools';
import { secret } from './canaries.ts';
import type { Row } from './table.ts';

/** The settings the old panel comes with. The file belongs to the old panel's code, which does not change any more. */
const file = resolve(import.meta.dirname, '../../../../config/settings.json');

/** The migrations of the old panel make these rows first, in this order; its command importSetting adds the rest. */
const first = [
  'db_version',
  'subscription_renewal_days',
  'stripe_publishable_key',
  'stripe_auto_billing_enabled',
  'balance_auto_renew_enabled',
  'stripe_grace_days',
];

const isSecret = (item: string): boolean =>
  /(key|secret|token|password)$/.test(item) && !/(sitekey|publishable_key|public_key)$/.test(item);

const text = (setting: object, column: string): string => {
  const value: unknown = Reflect.get(setting, column);
  if (typeof value !== 'string' && typeof value !== 'number') throw new TypeError(`a setting has no ${column}`);
  return String(value);
};

/** The table `config`: every setting as the old panel comes with it, but each key and password is a canary. */
export function settings(): readonly Row<'config'>[] {
  const list: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) throw new TypeError('settings.json is not a list');
  const rows = list.map((setting: unknown) => {
    if (typeof setting !== 'object' || setting === null) throw new TypeError('a setting is not an object');
    const item = text(setting, 'item');
    const value = item === 'db_version' ? baselineVersion : text(setting, 'value');
    return {
      item,
      value: isSecret(item) ? secret.config(item) : value,
      class: text(setting, 'class'),
      is_public: text(setting, 'is_public'),
      type: text(setting, 'type'),
      default: text(setting, 'default'),
      mark: text(setting, 'mark'),
    };
  });
  const place = ({ item }: { readonly item: string }): number =>
    first.includes(item) ? first.indexOf(item) : first.length;
  return rows.sort((a, b) => place(a) - place(b)).map((row, index) => ({ id: String(index + 1), ...row }));
}
