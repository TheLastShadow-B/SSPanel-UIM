import type { CaseFile, Group } from '../../case.ts';
import { themeCases } from '../../subscriptions.ts';

const surge: CaseFile = { name: 'surge', cases: () => themeCases('surge') };

export const subSurge: Group = { name: 'sub-surge', size: 'sub', files: [surge] };
