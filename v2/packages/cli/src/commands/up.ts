import { install } from '../lib/install.ts';

/** The part of `panel up` that runs in a container: the packages, then what @panel/copy prepares. */
export async function up(args: readonly string[]): Promise<number> {
  if (!process.env['PANEL_COPY_DIR']) {
    console.error('panel: a copy is started from outside a container, with v2/bin/panel up on your own machine');
    return 2;
  }
  if (!(await install())) return 2;
  return (await import('@panel/copy/prepare')).prepare(args);
}
