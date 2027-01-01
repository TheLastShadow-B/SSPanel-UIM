import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const openssl = (...args: string[]): Promise<unknown> => promisify(execFile)('openssl', args);

export interface Authority {
  /** The file with its certificate. */
  readonly file: string;
  /** Makes a certificate for a server of this name. Returns the files of it and of its key. */
  readonly sign: (host: string) => Promise<{ readonly certificate: string; readonly key: string }>;
}

/** An authority that exists for one run of a test, in a folder that Redis can read. Its certificates last a day. */
export async function makeAuthority(folder: string, name: string): Promise<Authority> {
  const [file, secret] = [join(folder, `${name}.crt`), join(folder, `${name}.key`)];
  const fresh = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
  const asAuthority = ['-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign'];
  await openssl(
    'req',
    '-x509',
    ...fresh,
    '-days',
    '1',
    '-subj',
    `/CN=${name}`,
    ...asAuthority,
    '-keyout',
    secret,
    '-out',
    file,
  );
  return {
    file,
    sign: async (host) => {
      const [certificate, key] = [join(folder, `${host}.crt`), join(folder, `${host}.key`)];
      const work = mkdtempSync(join(folder, 'work-'));
      try {
        writeFileSync(join(work, 'names'), `subjectAltName=DNS:${host}\n`);
        // the common name has room for 64 letters only, and nobody reads it any more
        await openssl('req', '-new', ...fresh, '-subj', '/CN=redis', '-keyout', key, '-out', join(work, 'request'));
        const by = ['-CA', file, '-CAkey', secret, '-CAcreateserial', '-CAserial', join(work, 'serial')];
        const what = ['-days', '1', '-extfile', join(work, 'names')];
        await openssl('x509', '-req', '-in', join(work, 'request'), ...by, ...what, '-out', certificate);
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
      // Redis runs as somebody else
      chmodSync(key, 0o644);
      return { certificate, key };
    },
  };
}
