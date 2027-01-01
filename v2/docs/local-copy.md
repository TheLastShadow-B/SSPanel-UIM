# The local copy

`v2/bin/panel up` starts the whole new panel in your worktree's slot on the test machine, with made-up data, a mailbox and a clock of its own. It takes about ten seconds and runs until `down`.

```sh
v2/bin/panel up                                    # the clock starts at the moment of the data and runs
v2/bin/panel up --clock 2026-03-01T09:30:00+08:00  # the clock stands still there
v2/bin/panel up --data path/to/dataset.json        # other data; database.md describes the format
v2/bin/panel clock 2026-03-31T23:59:58 --running   # move the clock; without --running it stands still
v2/bin/panel now                                   # what time the program itself has
v2/bin/panel down                                  # remove it all
```

- `up` replaces the copy that is there and takes the code as it is at that moment. Later changes are seen after the next `up`.
- `panel doctor` says whether a copy is running and whether it answers. `panel slot clean` removes it too.
- The data is the small dataset of `v2/tools/dataset`, the same one that the recordings start from. `nodes.ts` and `customers.ts` there say what each number stands for, and so do `node.name` and `user.remark`.
- The data is about one moment, `moment` in `v2/tools/dataset/src/moment.ts`: 1 March 2026, 09:30 in Shanghai. The clock therefore starts there; with the real time, plans would have ended and measurements would be old. Other data (`--data`) has the real time, unless `--clock` says otherwise.
- The data is loaded into the tables of the old panel, and the migrations run after that, as they will with real data.
- Every page asks to sign in first, and nobody can with this data: its customers have no password that is known. `sign-in.md` says how to give one to an operator or a customer.

## Opening it

Everything listens on 127.0.0.1 of the test machine only, so a browser needs an SSH tunnel. `up` prints the command. Open exactly the address it prints, `http://localhost:<port>/`: the panel refuses commands that come from pages of another address.

| Port of the slot's block | What answers |
| --- | --- |
| 10 | the reference panel |
| 11 | the copy: customers under `/`, the operator under `/admin/`, the API under `/api/v1` |
| 12 | the mailbox: its page and its API |

## What runs

| Container | Contents |
| --- | --- |
| `panel-<slot>-copy-panel` | the API server, which serves the built web apps as well. The node key is `copy-node-key` |
| `panel-<slot>-copy-mail` | [Mailpit](https://mailpit.axllent.org), on port 1025 for the panel. It keeps every mail and passes none on |

The database is `<prefix>copy` on the shared MariaDB, and the keys in Redis begin with `<prefix>copy:`. Whatever a dataset says, `up` sets its mail settings to the mailbox.

## The clock

`apps/api/dev/main.ts` starts the same program as `src/main.ts`, but with a clock that is read from a file. Only this start has it: `src/` does not know the folder `dev/`, and an image for production must leave it out.

- Timeouts, the expiry of keys in Redis and the `Date` header keep the real time.
- MariaDB keeps the real time too. Queries therefore never use `NOW()`; they get the time from the program.

## Tests against a copy

A file `v2/tools/copy/flows/<name>.flow.ts` is a test for Vitest that needs a running copy. `panel check` does not run them. They are for what only a copy has, such as the mailbox; what people do on the pages belongs into the check `web-flows`, see `web.md`.

```sh
v2/bin/panel host v2/tools/copy/copy.sh flows        # all of them, or: flows <name> <name>
v2/bin/panel host v2/tools/copy/check-copy.sh        # from nothing: up, every part, down
```

They run in a container that shares the network of the panel, so `localhost` means the same as for the operator. `flows/open.flow.ts` shows how to open pages with Playwright. The rest is in `src/index.ts`:

```ts
const mailbox = copyMailbox();
await mailbox.empty();
const mail = await mailbox.waitFor('customer2@example.com'); // subject, text, html, links
moveCopyClock('2026-03-31T23:59:58', { running: true }); // for everybody who uses the copy
```

`flows node` needs the reference panel as well, started with the clock that `check-copy.sh` gives it.

## The stand-in node

`v2/tools/node` does with `/mod_mu` what the program on a real node does. In each cycle it reads its settings, its customers and the audit rules, with the `ETag` of the last answer, and then reports traffic, addresses, detections and the measurements to the probe targets. Like the real one, it leaves out reports that would be empty. The values come from a seed; no connection is opened to a target.

```sh
v2/bin/panel run -- node v2/tools/node/src/main.ts --url http://panel-<slot>-ref-web --host panel.example.com \
  --key reference-node-key --nodes 1-4 --cycles 2 --interval 5
```

It writes one line for each request and ends with 1 when one did not work. Without arguments it lists its options. A panel refuses measurements whose time is not its own: with a clock that stands still, give the same time with `--time`. The real program measures on a timer of its own and starts by only reading; here both are part of every cycle.
