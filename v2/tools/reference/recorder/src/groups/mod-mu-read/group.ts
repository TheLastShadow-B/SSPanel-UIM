import type { Group } from '../../case.ts';
import { ping } from './ping.ts';

export const modMuRead: Group = { name: 'mod_mu-read', files: [ping] };
