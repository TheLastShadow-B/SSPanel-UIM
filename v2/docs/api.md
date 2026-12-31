# The API server

`v2/apps/api` answers everything that comes from outside. A feature is one folder in `src/features/` and one line in `src/features/index.ts`; the rest is done for it.

## Adding a route

```ts
const list = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes/{id}',
    access: { module: 'nodes', level: 'read' }, // or 'customer', or 'public'
    summary: 'One node',
    params: z.object({ id: z.coerce.number().int() }),
    answers: { 200: { description: 'The node', schema: single(node) } },
  },
  async ({ params, principal, services, log }) => ({ status: 200, body: { data: … } }),
);
export const nodes: Feature = { name: 'nodes', routes: [list] };
```

- **Schemas** that the web apps use too belong in `packages/contract`. A schema of an answer only describes: no defaults and no transformations.
- **Access** is one entry. The permission check, the description (`x-module`, `x-level`, `x-access`) and later the tools of agents read it. `edit` includes `read`. The modules are in `packages/contract/src/modules.ts`.
- **Input** is checked before the handler runs, and every wrong field is reported at once. Use `z.strictObject` for a body, so that a misspelt field is refused instead of ignored.
- **The database** is `db` in the call, one unit for each request; see `database.md`. Do not open others from `services.database`; only what several requests share has one of its own (below). When the database cannot be reached, the answer is 503 `unavailable`.
- **Failures**: `throw new ProblemError('not_found')`. The codes are in `packages/contract/src/problems.ts`; a new one is one line there. Any other exception becomes a 500 that says nothing about its cause, and a line in the log.
- **Order**: list an address without parameters before one that would match it too, such as `/things/new` before `/things/{id}`.
- **Tests** go next to the feature, use `testApp` from `src/testing/harness.ts`, and get every answer that the route describes at least once: `panel check api` counts them.
- **The description**: after a change, `panel check openapi` leaves the new one in `v2/.out/openapi.json`. Copy it to `v2/packages/contract/openapi.json`.

## What happens to every request

1. It gets a request id, made here. It is in the log, in `X-Request-Id`, and in `request_id` of a failure. The address of the sender is worked out (`src/access/address.ts`); handlers find it in `address`, and must not read the header themselves.
2. A request that changes something and carries a cookie must come from the panel's own pages: `Sec-Fetch-Site` says so, or, when it is missing or `same-site`, `Origin` is `PANEL_BASE_URL`. This holds for every address except `/mod_mu`, `/sub`, `/payment/notify` and `/callback`. A request with `Authorization: Bearer …` is judged by the key alone, and its cookies are not looked at.
3. The caller is identified (`Authenticate` in `src/access/principal.ts`): 401. A login that changes something also needs its token in `X-CSRF-Token`: 403. Then the module and level: 403 `insufficient_scope`, which names both.
4. The body must be JSON (415), not too large (413; 1 MiB unless the route says otherwise) and readable (400). Then the input is checked (422).
5. A `POST` by a known caller with an `Idempotency-Key` runs once. For 24 hours the same request gets the first answer again, with `Idempotency-Replayed: true`; the same key with another request gets 422; while the first is still running, 409. Only a success is kept. Without Redis such a request gets 503 and does not run.
6. The answer is compared with its schema. Outside production a mismatch is a 500. In production it is logged, and only what the schema describes is sent.

## Raw addresses

`/mod_mu` and `/sub` are mounted with `raw` instead of `routes` (`src/routing/raw.ts`). The handler returns the status, the headers in their order and spelling, and the bytes. No error format, no header and no JSON is added; unknown addresses below the prefix and exceptions get the answers that the mount itself defines. Node adds only `Date`, `Connection`, `Keep-Alive`, and `Transfer-Encoding: chunked` when the handler gives no `Content-Length`.

## The interface for nodes

`/mod_mu` is the feature `src/features/node-api/`. An address is one line in its `index.ts`; `nodeMount` puts the rest around it.

- **Who may ask** is decided by `refusal` in `guard.ts` before a handler runs: the key, the limits, the switch for the interface, the `Host` and the address of a node. The order is part of the interface, because it decides what is counted.
- **Limits** are for each address and each key, so many in a minute. `withinLimits` in `src/access/limits.ts` counts them in Redis and takes the names, so other features can use it. The minute is one of real time, `services.realTime`, and not of the panel's clock, because the clock of the local copy can stand still. Without Redis a request that would be counted fails.
- **What is not there** gets the old panel's page for 404 or 405 without a look at the key, and is not counted. A failure gets its page for 500. The pages are in `pages.ts`.
- **A handler** gets the call of a raw address and `query`, the part behind the `?` as PHP reads it. A parameter such as `{id}` is a number of one digit or more, as text. `answer.ts` has the answers: `json`, `done`, `refused`, and `dataWithEtag` for data that a node asks for again and again.
- **The node** that a request is about comes from `forNode` in `node.ts`, which also answers when there is none or when it is hidden. The id is compared as the text that was sent.
- **Rows** are checked with a schema before they go to a node, as everything from outside is.
- **Asking for the customers** is also the sign that a node is alive: it sets `node_heartbeat`, also when the answer is 304 or that the node has used up its bandwidth.
- **Many nodes at the same moment** share the work, because they tend to ask in the same second and one program answers them all. `customer-lists.ts` reads the customers and their devices once for all nodes that wait, and writes a list once for all nodes that are to hear the same. Whoever asks while a reading runs gets the next one: nobody hears what was read before they asked, and nothing is kept, so a banned customer is gone at the next request. `customers-cost.test.ts` notices when a list becomes expensive. It counts statements, timers and processor time in comparison with fixed work, because the clock of a busy machine proves nothing.
- **HEAD** is answered by the route for GET, without the body.

## Long work

The program has one thread, so whatever it does for one request, all others wait for. `src/load/` has what helps:

- `shared(work)` lets everybody who asks at about the same moment share one piece of work that begins after they asked. One runs and one waits at most. The work belongs to no single request, so it opens a unit of its own, `services.database.unit({ newest: true })`.

  Work that is not done after 10 seconds is abandoned, because everybody who asks later waits for it: those who share it get an error, and the next one begins. The work itself cannot be ended from here. It stays open until it ends by itself, and as long as that takes it keeps the connection on which it waits for the database. At most five may be open like that, half of the connections of the program; until one of them ends, whoever asks gets an error at once. Work gets an `AbortSignal` that says it was abandoned. Look at it before each further question to the database.
- `inPieces(items, each)` goes through a long list and lets others have a turn after every few hundred items. Use it for everything that can be thousands of rows.
- `oneByOne()` lets those who are ready at the same moment go on one after the other, with a turn for others in between.

`request.signal` says whether the caller has gone away. Look at it before long work that only the caller needs.

## The web apps

`PANEL_WEB_DIR` names a folder with the built apps in `customer/` and `admin/`, as `apps/web/tools/build.ts` writes them. The server then answers every address that no feature has with a page or file of the operator's app below `/admin/`, and of the customers' app elsewhere (`src/web/web.ts`). Addresses below `/api`, `/mod_mu`, `/sub`, `/payment/notify` and `/callback` are never answered with a page. Without the key the API works alone.

## Starting it

`src/program.ts` is the program; it is handed nothing but its clock. `src/main.ts` starts it with the system's clock and is what gets delivered. `dev/main.ts` starts it with a clock that a file moves, for the local copy (`local-copy.md`). Nothing in `src/` may import from `dev/`, and a test watches that.

## The log

One line of JSON for each request: time, request id, method, the pattern of the route (never the address that was asked for), status, milliseconds. Never hand a header, an address or a body to the logger. From the message of an unexpected exception, every value that the request carried and every secret of the configuration is taken out.
