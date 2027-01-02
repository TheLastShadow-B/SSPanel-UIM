# The API server

`v2/apps/api` answers everything that comes from outside. A feature is one folder in `src/features/` and one line in `src/features/index.ts`; the rest is done for it.

## Adding a route

```ts
const list = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes/{id}',
    access: { module: 'nodes', level: 'read' }, // or 'customer', 'public' or 'session'
    summary: 'One node',
    params: z.object({ id: z.coerce.number().int() }),
    answers: { 200: { description: 'The node', schema: single(node) } },
  },
  async ({ params, principal, services, log }) => ({ status: 200, body: { data: … } }),
);
export const nodes: Feature = { name: 'nodes', routes: [list] };
```

- **Schemas** that the web apps use too belong in `packages/contract`. A schema of an answer only describes: no defaults and no transformations.
- **Access** is one entry. The permission check, the description (`x-module`, `x-level`, `x-access`) and later the tools of agents read it. `edit` includes `read`. The modules are in `packages/contract/src/modules.ts`. `session` is only for the session itself: it lets in a banned account, and somebody who is not signed in, without a `principal`.
- **The size of a body**: 1 MiB, unless the route says `bodyLimit`. It is refused before it is read when the request says how long it is.
- **A password** is only checked through `services.passwordQueue`, which keeps slow checks from taking the whole program (`sign-in.md`).
- **A route that signs somebody in** needs `onlyFromOwnPages: true`, so that another website cannot sign a visitor in to an account of its own.
- **Input** is checked before the handler runs, and every wrong field is reported at once. Use `z.strictObject` for a body, so that a misspelt field is refused instead of ignored. An address that takes no questions says so with `query: noQuestions`, and then refuses one that comes.
- **The database** is `db` in the call, one unit for each request; see `database.md`. Open another from `services.database` only for what must be the newest state (`{ newest: true }`), or for what several requests share (below). When the database cannot be reached, or gives no answer in time, the answer is 503 `unavailable`; no question waits longer than 20 seconds.
- **Failures**: `throw new ProblemError('not_found')`. The codes are in `packages/contract/src/problems.ts`; a new one is one line there. Any other exception becomes a 500 that says nothing about its cause, and a line in the log.
- **Order**: list an address without parameters before one that would match it too, such as `/things/new` before `/things/{id}`.
- **Tests** go next to the feature, use `testApp` from `src/testing/harness.ts`, and get every answer that the route describes at least once: `panel check api` counts them.
- **The description**: after a change, `panel check openapi` leaves the new one in `v2/.out/openapi.json`. Copy it to `v2/packages/contract/openapi.json`.

## What happens to every request

1. It gets a request id, made here. It is in the log, in `X-Request-Id`, and in `request_id` of a failure. The address of the sender is worked out (`src/access/address.ts`); handlers find it in `address`, and must not read the header themselves.
2. A request that changes something and carries a cookie must come from the panel's own pages: `Sec-Fetch-Site` says so, or, when it is missing or `same-site`, `Origin` is `PANEL_BASE_URL`. This holds for every address except `/mod_mu`, `/sub`, `/payment/notify` and `/callback`. A request with `Authorization: Bearer …` is judged by the key alone, and its cookies are not looked at. A route with `onlyFromOwnPages` asks this of every request.
3. The caller is identified (`Authenticate` in `src/access/principal.ts`; `sign-in.md` says how a session does it): 401. A login that changes something also needs its token in `X-CSRF-Token`: 403. A request that reads needs none, but one that comes along is checked the same way: it says for which login the page asks, and the browser may have another one by now. An account that is banned: 403 `account_banned`. Then the module and level: 403 `insufficient_scope`, which names both.
4. The body must be JSON (415), not too large (413; 1 MiB unless the route says otherwise) and readable (400). Then the input is checked (422).
5. A `POST` by a known caller with an `Idempotency-Key` runs once. For 24 hours the same request gets the first answer again, with `Idempotency-Replayed: true`; the same key with another request gets 422; while the first is still running, 409. Only a success is kept. Without Redis such a request gets 503 and does not run.
6. The answer is compared with its schema. Outside production a mismatch is a 500. In production it is logged, and only what the schema describes is sent.
7. Below `/api` the header `Date` is set from the panel's clock, also with a failure, because the web apps count "… ago" from it and every other time in an answer goes by that clock.

## Raw addresses

`/mod_mu` and `/sub` are mounted with `raw` instead of `routes` (`src/routing/raw.ts`). The handler returns the status, the headers in their order and spelling, and the bytes. No error format, no header and no JSON is added; unknown addresses below the prefix and exceptions get the answers that the mount itself defines. An address that differs from a prefix only in capitals gets the mount's answer for an unknown one. Node adds only `Date`, `Connection`, `Keep-Alive`, and `Transfer-Encoding: chunked` when the handler gives no `Content-Length`.

## The interface for nodes

`/mod_mu` is the feature `src/features/node-api/`. An address is one line in its `index.ts`; `nodeMount` puts the rest around it.

- **Who may ask** is decided by `refusal` in `guard.ts` before a handler runs: the key, the limits, the switch for the interface, the `Host` and the address of a node. The order is part of the interface, because it decides what is counted.
- **Limits** are for each address and each key, so many in a minute. `withinLimits` in `src/access/limits.ts` counts them in Redis and takes the names, so other features can use it. The minute is one of real time, `services.realTime`, and not of the panel's clock, because the clock of the local copy can stand still. Without Redis a request that would be counted fails.
- **What is not there** gets the old panel's page for 404 or 405 without a look at the key, and is not counted. A failure gets its page for 500. The pages are in `pages.ts`.
- **A handler** gets the call of a raw address and `query`, the part behind the `?` as PHP reads it. A parameter such as `{id}` is a number of one digit or more, as text. `answer.ts` has the answers: `json`, `done`, `refused`, and `dataWithEtag` for data that a node asks for again and again.
- **The node** that a request is about comes from `forNode` in `node.ts`, which also answers when there is none or when it is hidden. The id is compared as the text that was sent.
- **Rows** are checked with a schema before they go to a node, as everything from outside is.
- **Asking for the customers** is also the sign that a node is alive: it sets `node_heartbeat`, also when the answer is 304 or that the node has used up its bandwidth.
- **Many nodes at the same moment** share the work, because they tend to ask in the same second and one program answers them all. `customer-lists.ts` reads the customers and their devices once for all nodes that wait, and writes a list once for all nodes that are to hear the same. Whoever asks while a reading runs gets the next one: nobody hears what was read before they asked, and nothing is kept, so a banned customer is gone at the next request. `customers-cost.test.ts` and `customers-time.test.ts` notice when a list becomes expensive. They count statements and timers, and processor time in comparison with fixed work, because the clock of a busy machine proves nothing.
- **HEAD** is answered by the route for GET, without the body.
- **A report** is read by `reportOf` in `reports.ts`: a list under `data`, whose entries are read with `field`, which gives null for what is not there. What an entry says becomes a number by the rules of PHP, from `@panel/legacy`.
- **The same report again.** A node that hears nothing for 5 seconds sends the same bytes again, up to three times, and the last of them comes at most 21 seconds after the first. What does harm when it is written twice is therefore read by `reportThatCounts`. It notes in the table `node_report` which report the node sent last, as a hash of its bytes and the time at which it first arrived, in the same transaction as everything that the report changes. The same bytes from the same node within 25 seconds of that time are answered with success and change nothing. Later they count: two reports can have the same bytes by chance. Times are compared in whole seconds, as the table has them, so from 26 seconds on it is always another report, and a node may report every 30 seconds. `differences.md` says what can count twice all the same.
- **Reports wait in a line** (`report-line.ts`). Two are booked at a time, in the order in which they came, and those that wait have no connection to the database. One that comes again while the first is waiting or being booked shares its place and its answer, and takes its place if it fails. When nobody waits for the answer any more, a report that has not begun is dropped, and one that is being booked is taken back at the end: the node did not hear of it and sends it again.
- **Traffic** is booked by `traffic.ts` in one transaction: the customers in `customer-counters.ts`, the log of today in `hourly-log.ts` when `traffic_log` is on, and last the node. Rows are locked in this order everywhere, so that reports at the same moment all count and do not block each other for good: the note about the last report, the customers by their ids, their days in the log, the node. A node that is removed meanwhile has no row any more, and its customers are booked all the same. The bytes are added in the program (`traffic-sums.ts`), never in SQL: MariaDB makes a floating-point number of its own from a text, and the last digits would differ. The rate comes from `node-rate.ts` and counts against the quota; `transfer_total`, the log and the node get what really went through.
- **Each entry of a report of traffic stands for itself.** `traffic.ts` decides by the values, before it writes anything, whether an entry can be booked: whether the customer is there, the bytes are numbers, and the sums fit into the columns. What cannot be is handed to `set-aside.ts`, and everybody else is booked. A damaged day in the log of the hours stays as it is and costs nobody the booking. Never catch an error of the database there: it is not the fault of an entry, and the whole report has to fail with it, so that the node sends it again.
- **What was set aside** is one warning for each report, with at most 20 entries; `configuration.md` explains it. It is written after the commit: what `book` returns to `reportThatCounts` is done once everything has been kept, so a report that is taken back or comes again says nothing. Only numbers are repeated in it, because any other text that a node sends can be everything, also a secret.
- **Results of the probes** go to the address where the node asks what to measure. `probe-report.ts` compares them with those settings and tells the node in Chinese what is wrong, with status 422. What the results mean is in `packages/core/src/probes/`.

## The subscriptions

`/sub/<token>/<format>` is the feature `src/features/subscription/`. A customer's app asks there for a file with the nodes in the form that it reads. `mount.ts` puts the steps in their order, and each step has a file of its own:

| Step | Where |
| --- | --- |
| The address is decoded, taken apart, and each part is decoded once more. What does not fit gets the page for 404, and another method than GET and HEAD the one for 405 | `mount.ts` |
| Who gets a subscription: the switch, the `Host`, the limits, the token and whether the customer is banned. For everybody else there is one answer, so a banned customer and a token that nobody has look the same | `customer.ts` |
| Which nodes, and in what order | `nodes.ts` |
| The entry of the customer's group in place of the address that nodes behind a relay have in common | `entry-groups.ts` |
| The file | `formats/` |
| The row in `subscribe_log`, and the mail about a new address | `log.ts` |

- **A format** is one file in `formats/` and one line in `index.ts`. It is given the customer, the nodes and the customer's link, and returns text, or bytes when half of a character is in it (`format.ts`). The settings of a node were written by hand, so any value can stand at any place in them: read them with `phpAt`, `phpInt` and the others of `legacy.md`, which do what PHP does with a value of the wrong kind.
- **Clash and Stash** share what the settings of a node mean and how the nodes get into a profile: `formats/clash-like.ts`. The fields stand in the file of each app, also where they are the same today. Stash has a core of its own, and other names for Hysteria 2.
- **A profile** is what stands around the nodes. The operator's own is a row of `app_profile`, and without one the profile in `profiles/` counts, which comes with the program. A format that names a profile gets it; `cmfa` and `calsh-hako` take the nodes from `clash` and put them into a fixed profile. `profiles/` holds nothing but these fixed texts, because the check `private` lets addresses of public services stand there. `clash.json` and `stash.json` are the settings that `config/appprofile.php` gives the old panel, and a test compares them; `config/appprofile.example.php` has another one for Stash.
- **Surge** reads lines of text, which `formats/surge.ts` puts together: a function for each kind of node says which options its line has, and `option` alone writes a value into it. Nothing is escaped, so a comma or a line break in a name or in a setting stands in the file as it is. The regions come from the names of the nodes, and the first one in the list counts. Everything around the nodes is fixed and stands in `profiles/surge.json`; the operator cannot change it. No setting of a node makes this format fail: a node that Surge would not understand is left out, also one whose method of Shadowsocks 2022 is no text.
- **Limits** are for each address and each token, in this order. A request that the token's limit refuses has counted for the address, and one that the address's limit refuses does not count for the token. An address of IPv6 counts as its network of 64 bits. A token counts as it is stored, so its customer is looked for before it is counted; one that nobody has counts as it was sent. HEAD counts like GET. A format that does not exist, a wrong `Host` and the switch refuse before anything is counted.
- **The name of the client program** comes from a stranger and is shown on pages. `<` and `>` are stored as `&lt;` and `&gt;`. A name that does not fit into the column then is refused, never cut.
- **The notice about a new address** comes after the row in `subscribe_log`, and nothing that goes wrong with it reaches the app: it is a line in the log, `the notice about a new address failed`. Without the row there is no subscription. Who wants notices by messenger gets a mail until there are messengers, and the log says so without naming anybody.
- **Files are made two at a time**, and other requests go first (`src/load/turns.ts`). A file with 500 nodes takes the process some 30 ms. When 200 apps ask for one at the same moment, the last of them waits for 6 to 10 seconds, most others for less than a tenth of one and the worst for less than half of one, and the process stays below 400 MB. Without turns it was 2.7 seconds for everybody else, and 1.3 GB. A file whose question to the database gets no answer gives its turn back when the limit of the question has passed.
- **300 apps can wait.** The next one gets 503 with `Retry-After: 5`, before anything is asked or counted. Only right tokens fill the line, so a stranger cannot keep customers out.
- **An app that hangs up** leaves the line at once. `mount.ts` and `customer.ts` look at `request.signal` before each step that costs something, so there is no further question, no file and no row for it. The status in the log is 499.
- **Every failure** is an exception and becomes the page for 500: a limit of 0, a method of Shadowsocks 2022 that is no text, a name of a program that is too long or not UTF-8, and a profile that is broken.

## The operator's nodes

`src/features/nodes/` answers what the operator's app, and later agents, want to know about the nodes. It only reads.

| Address below `/api/v1/admin` | What it is for |
| --- | --- |
| `GET /nodes` | all nodes at once, or those that the filters let through; `meta.total_unfiltered` says how many there are |
| `GET /nodes/status` | only what changes all the time, and whether customers can see the node, for a page that asks every 15 seconds |
| `GET /nodes/{id}` | everything about one node, its settings among it |
| `GET /nodes/{id}/connectivity` | the last 24 hours to each carrier and target. It belongs to the module `probes` |

What the words and numbers mean is in the description of the API (`packages/contract/src/nodes.ts`), because that is what an agent reads. What they are made of:

- **The state of a node and its problem** are decided in one place, `packages/core/src/nodes/node-state.ts`, by the time of the clock that the program is given. A node asks for its customers once a minute, and that is its check-in. So a node that is `late`, after 3 minutes, has missed two and is due with the third.
- **The carriers**: `packages/core/src/probes/` has the rules, `lines.ts` in `packages/program/src/probes/` finds the newest round of each node and says whether it still counts, and `connectivity.ts` reads the rounds of a day. A round counts until three times the time between two rounds of the node's own group have passed. One whose stamp is ahead of the panel's clock counts at once when it is at most 30 seconds ahead, which is what the panel takes from a node, and not at all before its time when it is further ahead. `rounds.ts`, beside `lines.ts`, reads what is stored: what cannot be read costs only the carrier or the target that it is about. Both answers go by the same rules. What is not known is `unknown` and never `down`; when a node that should measure has no round that counts, its problem is `not_measured`.
- **The end of a trouble** (`troublesOf` in `packages/core/src/probes/history.ts`): a round speaks for a carrier until three times the time between two rounds have passed, by the same rule as the newest one (`isFresh`), and by the time that was usual when it was made. What counts is the next round that measured this carrier; one without a word about it changes nothing. When that comes in time and says something else, the trouble ended with it, and `is_end_known` is true. When it says the same, both are one trouble. So a single round that is lost, which is most likely just when a line goes down or comes back, neither hides an end nor makes two troubles of one. When it comes later or not at all, nobody knows the end: `is_end_known` is false, `to` is the minute of the last round that still said it, and what comes after is a trouble of its own, even when it is the same as before. What goes on has `to: null` and no known end either. The cells and the shares know nothing of this: a minute that was not measured is not measured.
- **The country** is what the operator has set, or else what the name says (`packages/core/src/regions/region.ts`).
- **The settings** (`config.ts`): a value is shown when its name stands on a list of harmless ones, at its place, and everything else is `{"hidden": true}`. A new setting is therefore hidden until somebody adds it, to the list and to `config.test.ts`, which says for each who reads it. Ask whether it can ever be a secret, and whether it is free text: both stay hidden. The check has a list of its own (`harmless.ts` there), which is not to be a copy of this one. The list of columns in `row.ts` is the other half: `password` is not on it, so it is never read.
- **Who asks at about the same moment gets the same reading** (`reading.ts`), whether for the list or for the status. Whether somebody may ask is decided for each request before that. The days of two nodes at most are worked out at a time.
- **The cost**: a reading is four statements, however many nodes there are and however many people share it, and the measurements are read through the index by node and minute, only the newest of each. Write the question for the newest with `ORDER BY minute DESC LIMIT 1` and ask for nothing but the minute in it: for `MAX(minute)` the database reads every round of every node, and with a condition for another column it does so as long as it has not counted what is in the table, as after an import. `nodes.test.ts` notices both, and `v2/bin/panel run -- node v2/apps/api/dev/nodes-cost.ts` shows what the database does and how long it takes with 25 nodes and a week of rounds.
- **Text from outside**: the label, the address and the port of a target can come from a web address that somebody else runs. Everything else was written by the operator. All of it is plain data, and the description says so.

`panel check nodes-api` is the proof; `structure.md` says how it works.

## The faults of nodes

`GET /api/v1/admin/health/faults` (`src/features/faults/`) says what is broken now, all at once, or with `state=ended` what was broken, by page. It belongs to the module `nodes`. The worker finds the faults and the API only reads them; `health.md` says how. `meta.is_looking` is false when the worker stands still: then an empty list does not mean that all is well. `meta.notices_silence` is false when it looks too seldom to notice who has fallen silent. `meta.is_anybody_told` is false when no chat or no bot is set, or the chat is the group of the customers: then the faults are kept and nobody hears of them, and the page has to say so. `meta.settings_to_mend` names the settings because of which it is so, and never what is in them.

## Long work

The program has one thread, so whatever it does for one request, all others wait for. `src/load/` has what helps:

- `shared(work)` lets everybody who asks at about the same moment share one piece of work that begins after they asked. One runs and one waits at most. The work belongs to no single request, so it opens a unit of its own, `services.database.unit({ newest: true })`.

  Work that is not done after 10 seconds is abandoned, because everybody who asks later waits for it: those who share it get a `LateError`, for which the API answers 503, and the next one begins. The work itself goes on until the question it is at has ended, which has a limit too (`database.md`). So no more than two or three that were abandoned are open at a time, besides the one that runs. Each has one connection, or as many as it asks for at the same moment. Work gets an `AbortSignal` that says it was abandoned. Look at it before each further question to the database.
- `inPieces(items, each)` goes through a long list and lets others have a turn after every few hundred items. Use it for everything that can be thousands of rows.
- `turns(most)` lets so many pieces of work run at the same time. The others wait in the order in which they came, without a connection to the database if they ask for theirs only when it is their turn, and before each of them everybody else has a turn. Use it for work that is long in itself and that many ask for at once. Everybody who is to wait in the same line needs the same `turns`, so make it once.

  `mostWaiting` bounds the line: who comes then gets `LineIsFull`. Give the work the signal of its request, and whoever hangs up leaves the line with `HungUp`. `rounds` is how often the program goes through its loop before each piece. It takes one new connection in each round, so with one round and pieces of 30 ms no more than 30 new connections get in within a second, and all others wait: give work of that length 20. With `patienceMs`, whoever has waited that long gets a `LateError`: for what programs ask for again by themselves.
- `oneByOne()` is `turns(1)` without the work: it lets those who are ready at the same moment go on one after the other, with a turn for others in between.

**The pages never hold up the nodes.** Everything that a request under `/api/v1` asks of the database, the question for its session included, stands in the second line: all such requests together have at most half of the connections, and the rest waits apart from the nodes and the customers' apps (`database.md`). `app.ts` puts them there, in one place, and no feature has to do anything for it. The health address is the exception: whoever watches the panel asks it, and busy pages are no reason to say that the database does not answer. Only one thing can undo it: a page that begins shared work for which a node then waits too. Give the pages a `shared` of their own.

`request.signal` says whether the caller has gone away. Look at it before long work that only the caller needs.

### Playing a burst

`v2/bin/panel run -- node v2/apps/api/dev/burst.ts` starts the panel as a program, on a database of its own with 10,000 customers and 100 nodes, and sends it what nodes send at a bad moment. Its nodes wait and repeat like the real ones. It takes less than a minute, and a name behind it plays only that part:

| Name | What happens | What has to come of it |
| --- | --- | --- |
| `many` | 100 nodes report within one second, each with 1,000 of the same customers, and the log of hours is on | everything is booked once; every node hears so within its four tries; another small request waits 500 ms at most; the program stays below 500 MB |
| `usual` | 25 nodes with 300 customers each | everything is booked once, and each answer comes within a second |
| `addresses` | the addresses of 1,000 customers from one node, and then from 100 nodes | less than 300 ms for one; every node hears that it worked; another small request waits 500 ms at most |
| `held` | somebody else has a customer locked for 7 seconds, longer than a node waits | booked once, and the node hears so |
| `killed` | the program is killed after a report was booked and while another one is being booked, and is started again | each is booked once, and the nodes hear so |

It writes what it measured and ends with 1 when something is not so. `panel check` does not run it, because on a machine where other checks are running the times say little. Run it after a change to how reports are taken or to `src/load/`.

## The web apps

`PANEL_WEB_DIR` names a folder with the built apps in `customer/` and `admin/`, as `apps/web/tools/build.ts` writes them. The server then answers every address that no feature has with a page or file of the operator's app below `/admin/`, and of the customers' app elsewhere (`src/web/web.ts`). Addresses below `/api`, `/mod_mu`, `/sub`, `/payment/notify` and `/callback` are never answered with a page. Without the key the API works alone.

## Starting it

`src/program.ts` is the program; it is handed nothing but its clock. `src/main.ts` starts it with the system's clock and is what gets delivered. `dev/main.ts` starts it with a clock that a file moves, for the local copy (`local-copy.md`). Nothing in `src/` may import from `dev/`, and a test watches that.

## The log

One line of JSON for each request: time, request id, method, the pattern of the route (never the address that was asked for), status, milliseconds. Never hand a header, an address or a body to the logger. From the message of an unexpected exception, every value that the request carried and every secret of the configuration is taken out.
