import type { Settings } from '@panel/db';
import { fromPhpJson, isPhpArray, phpAt, phpMapOf, phpTrim, type PhpValue } from '@panel/legacy';
import type { Customer } from './customer.ts';
import type { SubscribedNode } from './format.ts';

// Nodes behind a relay have one address in common. Customers are spread over several entries of that relay: each one
// gets the address of the own group instead, so an entry that is blocked or attacked is lost for that group only.

export const entrySettings = ['entry_shared_domain', 'entry_group_domains'] as const;

/** A text with something in it. Half of a character is something too. */
const isNamed = (value: PhpValue): boolean =>
  typeof value === 'string' ? phpTrim(value) !== '' : value instanceof Uint8Array;

/** `$a ?? $b ?? $c` */
const firstOf = (...values: readonly PhpValue[]): PhpValue => values.find((value) => value !== null) ?? null;

/** The column for the group of a customer holds numbers up to this one, and 0 stands for none. */
const lastGroup = 255;

/** The groups by their number, in the order in which they were written. A list without numbers counts from 1. */
function groupsOf(text: string): readonly (readonly [group: number, domain: string])[] {
  const value = fromPhpJson(text);
  if (!isPhpArray(value)) return [];
  const entries = [...phpMapOf(value)];
  const isList = entries.every(([key], index) => key === String(index));
  return entries.flatMap(([key, domain], index) => {
    const group = isList ? index + 1 : /^[1-9][0-9]*$/.test(key) ? Number(key) : 0;
    return group > 0 && group <= lastGroup && typeof domain === 'string' && isNamed(domain)
      ? [[group, phpTrim(domain)] as const]
      : [];
  });
}

/** Every reader of these settings takes the name of the server from another place, so all of them have to be there. */
function isSafeVmessOrVless(isVless: boolean, settings: PhpValue): boolean {
  const at = (...path: readonly (string | number)[]): PhpValue => phpAt(settings, ...path);
  // WebSocket, HTTP/2, gRPC and HTTP headers carry a name that the app takes from the address
  if (!['', 'tcp'].some((plain) => plain === firstOf(at('network'), 'tcp'))) return false;
  if (firstOf(at('header', 'type'), 'none') !== 'none') return false;

  const security = firstOf(at('security'), 'none');
  if (isVless && security === 'reality') return isNamed(at('reality-opts', 'server_names', 0));
  const isEncrypted = security === 'tls' || (isVless && security === 'xtls');
  if (!isEncrypted) return true;

  const header = at('header', 'request', 'headers', 'Host', 0);
  if (!isNamed(firstOf(header, at('host')))) return false;
  if (isVless) return true;
  // Surge asks for the name in more places, and takes the first that is there, also when it is empty
  const ws = firstOf(at('ws-opts'), at('ws_opts'));
  const wsHost = isPhpArray(ws) ? phpAt(ws, 'headers', 'Host') : null;
  return isNamed(firstOf(at('sni'), wsHost, header, at('host')));
}

/**
 * Whether another address changes nothing but where the app connects to. Without a name in the settings of the node,
 * the app takes the address for the name that it asks for and that the certificate must have. Such a node keeps the
 * address that all of them share, which still leads to every entry.
 */
function onlyAddressChanges({ kind, settings: given }: SubscribedNode): boolean {
  const settings = isPhpArray(given) ? given : [];
  const at = (...path: readonly (string | number)[]): PhpValue => phpAt(settings, ...path);
  switch (kind) {
    case 0:
      // a plugin sends the address as its host
      return firstOf(at('plugin'), '') === '';
    case 1:
      return true;
    case 2:
    case 15:
      return isNamed(at('host'));
    case 14: {
      const network = firstOf(at('header', 'type'), at('network'), 'tcp');
      return ['', 'tcp', 'none'].some((plain) => plain === network) && isNamed(at('host'));
    }
    case 11:
    case 12:
      return isSafeVmessOrVless(kind === 12, settings);
    default:
      return false;
  }
}

/** As strcasecmp() compares: only the letters A to Z are the same as small ones. */
const small = (text: string): string => text.replaceAll(/[A-Z]/g, (letter) => letter.toLowerCase());

/** The nodes with the entry of this customer's group in them. Without a shared address and groups, nothing changes. */
export function withEntries(
  nodes: readonly SubscribedNode[],
  customer: Customer,
  settings: Settings<(typeof entrySettings)[number]>,
): readonly SubscribedNode[] {
  const shared = phpTrim(settings.text('entry_shared_domain', ''));
  const groups = groupsOf(settings.text('entry_group_domains', '[]'));
  if (shared === '' || groups.length === 0) return nodes;
  // a group that somebody picked and that is gone now counts as none
  const [, domain] =
    groups.find(([group]) => group === customer.entry_group) ??
    groups[Number(customer.id % BigInt(groups.length))] ??
    [];
  if (domain === undefined) return nodes;
  return nodes.map((node) =>
    small(node.server) === small(shared) && onlyAddressChanges(node) ? { ...node, server: domain } : node,
  );
}
