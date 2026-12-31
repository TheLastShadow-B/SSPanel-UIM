import { createWording } from '../../wording/create.ts';
import type { zh } from './zh.ts';

export type Wording = typeof zh;
export const { WordingContext, useWording } = createWording<Wording>();
