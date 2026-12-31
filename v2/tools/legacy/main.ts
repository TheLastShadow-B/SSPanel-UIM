import { install } from '../../packages/cli/src/lib/install.ts';

// the packages may not be there yet, so nothing that needs them is loaded before they are
if (!(await install())) process.exit(2);
const { compare } = await import('./compare.ts');
process.exit(await compare(process.argv.slice(2)));
