import { features } from './features/index.ts';
import { describeApi } from './openapi.ts';
import { faultsOf, nameOf } from './routing/faults.ts';

// Prints what the server says about itself, for `panel check openapi` and `panel check api`.
const faults = faultsOf(features);
const routes = features
  .flatMap((feature) => feature.routes ?? [])
  .map((route) => ({ name: nameOf(route), answers: Object.keys(route.answers) }));
let document: object | null = null;
try {
  document = describeApi(features);
} catch (error) {
  faults.push({
    where: 'the description',
    fault: `cannot be made: ${error instanceof Error ? error.message : 'unknown'}`,
  });
}
console.log(JSON.stringify({ features: features.map(({ name }) => name), routes, faults, document }));
