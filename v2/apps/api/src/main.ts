import { systemClock } from '@panel/core';
import { run } from './program.ts';

// The start of the delivered program. Its time is the system's, and nothing it is given can change that.
await run(systemClock);
