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
- **The database** is `db` in the call, one unit for each request; see `database.md`. Do not open others from `services.database`. When the database cannot be reached, the answer is 503 `unavailable`.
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
- **HEAD** is answered by the route for GET, without the body.
- **A report** is read by `reportOf` in `reports.ts`: a list under `data`, whose entries are read with `field`, which gives null for what is not there. What an entry says becomes a number by the rules of PHP, from `@panel/legacy`. A node that gets an error sends the same report again, so nothing that was written may count twice then.
- **Traffic** is booked by `traffic.ts` in one transaction: the customers in `customer-counters.ts`, the log of today in `hourly-log.ts` when `traffic_log` is on, and last the node. All of it counts or nothing. The rows of the customers are locked first, in the order of their ids, so that reports at the same moment all count and do not block each other for good. The bytes are added in the program (`traffic-sums.ts`), never in SQL: MariaDB makes a floating-point number of its own from a text, and the last digits would differ. The rate comes from `node-rate.ts` and counts against the quota; `transfer_total`, the log and the node get what really went through.
- **A customer who is not there** in a report of traffic is one decision, `UnknownCustomer` in `traffic.ts`.
- **Results of the probes** go to the address where the node asks what to measure. `probe-report.ts` compares them with those settings and tells the node in Chinese what is wrong, with status 422. What the results mean is in `packages/core/src/probes/`.

## The web apps

`PANEL_WEB_DIR` names a folder with the built apps in `customer/` and `admin/`, as `apps/web/tools/build.ts` writes them. The server then answers every address that no feature has with a page or file of the operator's app below `/admin/`, and of the customers' app elsewhere (`src/web/web.ts`). Addresses below `/api`, `/mod_mu`, `/sub`, `/payment/notify` and `/callback` are never answered with a page. Without the key the API works alone.

## Starting it

`src/program.ts` is the program; it is handed nothing but its clock. `src/main.ts` starts it with the system's clock and is what gets delivered. `dev/main.ts` starts it with a clock that a file moves, for the local copy (`local-copy.md`). Nothing in `src/` may import from `dev/`, and a test watches that.

## The log

One line of JSON for each request: time, request id, method, the pattern of the route (never the address that was asked for), status, milliseconds. Never hand a header, an address or a body to the logger. From the message of an unexpected exception, every value that the request carried and every secret of the configuration is taken out.
