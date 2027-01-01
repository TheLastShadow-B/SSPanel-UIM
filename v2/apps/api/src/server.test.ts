import { expect, test } from 'vitest';
import type { Feature } from './routing/feature.ts';
import { createHttpServer, listen, stop } from './server.ts';
import { example, rawExample } from './testing/example.ts';
import { fetchFrom, testApp } from './testing/harness.ts';

test('a request that is running when the server stops still gets its answer', async () => {
  const started = Promise.withResolvers<undefined>();
  const finish = Promise.withResolvers<undefined>();
  const slow: Feature = {
    name: 'slow',
    raw: [
      {
        prefix: '/slow',
        guardedBy: 'nothing, in a test',
        bodyLimit: 0,
        routes: [],
        otherwise: async () => {
          started.resolve(undefined);
          await finish.promise;
          return { status: 200, headers: [], body: 'done' };
        },
        failure: () => ({ status: 500, headers: [], body: '' }),
      },
    ],
  };
  const { app, services } = testApp({ features: [slow] });
  const server = createHttpServer(app, services);
  const port = await listen(server, { host: '127.0.0.1', port: 0 });
  const answer = fetchFrom(port, '/slow');
  await started.promise;

  const stopped = stop(server);
  await expect(listen(createHttpServer(app, services), { host: '127.0.0.1', port })).resolves.toBe(port);
  finish.resolve(undefined);
  const response = await answer;
  expect(response.statusCode).toBe(200);
  response.resume();
  await stopped;
});

test('the time of the panel is the only one on the wire, and the nodes get that of the server as before', async () => {
  const { app, services } = testApp({ features: [example, rawExample] });
  const server = createHttpServer(app, services);
  const port = await listen(server, { host: '127.0.0.1', port: 0 });
  const datesOf = async (path: string): Promise<readonly string[]> => {
    const response = await fetchFrom(port, path);
    response.resume();
    return response.headersDistinct['date'] ?? [];
  };
  expect(await datesOf('/api/v1/admin/things')).toEqual(['Sat, 31 Jan 2026 12:00:00 GMT']);
  const [ofTheServer = '', ...others] = await datesOf('/mod_mu/bytes');
  expect(others).toEqual([]);
  expect(Math.abs(Date.parse(ofTheServer) - Date.now())).toBeLessThan(60_000);
  await stop(server);
});
