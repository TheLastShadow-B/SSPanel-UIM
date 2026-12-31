import file from './canaries.json' with { type: 'json' };

/** A secret of one kind, and the text that every value of this kind contains. */
export type Canary = Readonly<Record<'kind' | 'where' | 'text', string>>;

/** The list in canaries.json. A scan for secrets that got out can read that file, or this. */
export const canaries: readonly Canary[] = file.canaries;

/** Secrets that hold none of those texts, and why. */
export const withoutCanary: readonly Readonly<Record<'kind' | 'where' | 'why', string>>[] = file.without;

const base64 = (text: string): string => Buffer.from(text, 'latin1').toString('base64');

/** Values for the fields that hold a secret. The number makes them different from each other. */
export const secret = {
  pass: (id: string | number) => `canary-pass-${id}`,
  passwd: (id: string | number) => `canary-passwd-${id}`,
  uuid: (id: string | number) => `ca9a4700-0000-4000-8000-${String(id).padStart(12, '0')}`,
  apiToken: (id: string | number) => `canary-api-token-${id}`,
  subToken: (id: string | number) => `canary-sub-token-${id}`,
  totp: (id: number) => `CANARYTOTP${'ABCDEFGHIJKLMNOP'.slice(id % 16).padEnd(22, 'A')}`,
  invite: (id: string | number) => `canary-invite-${id}`,
  giftCard: (id: string | number) => `canary-gift-card-${id}`,
  nodePassword: (id: string | number) => `canary-node-password-${id}`,
  /** 32 bytes, which is what an X25519 key must have. */
  realityKey: (id: number) =>
    base64(`canary-reality-private-key-${String(id).padStart(5, '0')}`)
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, ''),
  /** The same with the four characters that the two alphabets of base64 write in their own way: here `-` and `_`. */
  realityKeyWithSigns: (id: number) =>
    base64(`canary-reality->>>???private-${String(id).padStart(3, '0')}`)
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, ''),
  /** As long as the method wants it: 16 or 32 bytes. */
  serverKey: (id: number, length: 16 | 32) =>
    base64(`canary-ss-${length}-`.padEnd(length - 3, '.') + String(id).padStart(3, '0')),
  obfs: (id: string | number) => `canary-obfs-${id}`,
  config: (item: string) => `canary-config-${item}`,
} as const;
