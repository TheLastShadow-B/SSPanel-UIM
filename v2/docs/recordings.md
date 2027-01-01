# Recordings

A recording says what the old panel did with one request: what it answered, byte for byte, and which rows of its database changed. The new panel is built against these files; nobody has to run PHP for that.

| Where | What |
| --- | --- |
| `recordings/<group>/<file>.txt` | the recordings: `mod_mu-read` and `mod_mu-write` for the nodes, and `mod_mu-targets`, which has the few that need more targets; `sub-clash` (clash, stash, cmfa, calsh-hako), `sub-surge`, `sub-request` (all that surrounds a profile) and `sub-window` (what a limit forgets after its minute) for the customers' apps; `jobs`, which has one small example |
| `recordings/coverage.txt` | which lines of the old code ran while recording |
| `recordings/not-covered.txt` | why the other lines did not run; written and reviewed by hand |
| `recordings/checksums.txt` | a checksum for each recording. The recorder writes it, so a recording that was changed in another way is noticed |
| `tools/dataset` | the made-up data that every recording starts from, made from a seed. `nodes.ts` and `customers.ts` say what each number stands for; the database says it too, in `node.name` and `user.remark`. For `/sub` it makes other data, in `subscriptions/`: see below |
| `tools/dataset/src/canaries.json` | what every made-up password, key and token looks like, so that a scan finds one that got out; and the few that look like nothing, each with the reason. `derivedKeys` gives the Shadowsocks 2022 keys of a dataset, which are among those |
| `tools/reference/recorder` | the recorder. Its cases are in `src/groups/`, its seed is in `seed` |
| `tools/replay` | the replay: sends the recorded requests to the new panel and compares |

## A recording

The first lines of a file name the commit of the old panel, the seed and the checksum of the data, and the version of everything it ran on. Then:

```
=== traffic/customer-text-more
about user_id is the number and then letters
shows body-numbers-as-text
clock 1772328600 = 2026-03-01T09:30:00+08:00
zone Asia/Shanghai
start dataset
client 127.0.0.1
request POST /mod_mu/users/traffic?key=reference-node-key&node_id=7
header Host: panel.example.com
header Content-Type: application/json
> {"data":[{"user_id":"2abc","u":10,"d":20}]}
answer 200
header Content-Type: application/json
> {"ret":1,"msg":"ok"}
changed user id=2
- u = 2147483648
+ u = 2147483658
```

(Shortened: more columns changed, and a row of `node`.)

- **`size`** in the first lines says which data it was made from: `makeDataset(seed, size)` gives it. `small` is for the nodes, and for `sub-window`; `targets` is the same with more targets for their probes and without the rows from the seed, and `sub` is for the other recordings of the customers' apps.
- **`shows`** names cases of `src/required.ts`. Each of them needs at least one recording.
- **`clock`** is the moment on every clock of the panel. It stands still.
- **`config <name>`** and **`setting <name>`** are there when a setting of `config/.config.php` (as JSON) or of the table `config` is not the usual one. The recorder refuses a case that sets a value of `config.php` which is there anyway. `setting <name> is not there` means that the table has no row for it.
- **`start`** is `dataset`, with nothing counted for the rate limits yet, or `after <name>`: the database and the limits are as the recording before left them.
- **`waits 30`** means that 30 seconds of real time pass before the request. The clock of the recording goes on by as much.
- **`client`** is the address that the request comes from. **`times 120`** means that the same request was sent so often, and every answer was this one.
- **A request** goes to the panel over a plain socket, exactly as it stands here: no library mends the method, the address or a header on the way. What the web server refuses before the panel sees it is not recorded.
- **`header`** lines of an answer are sorted by name. `src/headers-left-out.json` lists those that are left out, each with its reason. `Content-Length` of a request is left out too: it follows from the body.
- **A body** has a line for each piece: `> text`, `| text` with a line break after it, `% text` with bytes written as `%0D`. Put together, the pieces are the exact bytes. Long JSON is cut after commas and brackets, so that a difference is one line.
- **`counted`** lines say what the limits of `/mod_mu` have counted afterwards, for each address and each key. Recordings about those limits have them, because many refusals look the same. They are there for the reader: the replay does not compare them, and how the new panel keeps its counts is its own affair.
- **Changes** are `added`, `changed` or `removed`, with the table and its key, then `-` before and `+` after. A value is `= text`, `% text` with `%XX`, `is empty` or `is null`: the text that MariaDB prints. `changes nothing` stands alone.
- **A job** has `job <words after php xcat>` and `exit <code>` instead of the request and the answer. Mail that it queues is an added row of `email_queue`.

Read them in code with `readFile` from `@panel/recorder`.

## The replay

```sh
v2/bin/panel check recordings mod_mu-read              # a group
v2/bin/panel check recordings mod_mu-read/node-info    # a file, a recording, or whatever begins with these letters
v2/bin/panel check recordings all
```

Each recorded request goes over a socket to the real server of `apps/api`, on a database of its own with the same data. The clock, the time zone, the settings, the address of the client and what the limits have counted are as the recording says. Then these have to be the same, byte for byte:

- the status and the body;
- every header, with its spelling. One that is missing counts, and so does one too many. Only those in `headers-left-out.json` are not looked at. The order of different headers is not in the recordings, so it is not compared;
- every changed row in every table, also in tables that the recording does not name. A table or column that only the new panel has counts too, unless the table is in `tools/replay/src/only-new.ts`, with the reason why the new panel writes there. A table of the old panel cannot be in it.

It takes a few seconds for all of them, except where a recording waits: about a minute with `mod_mu-read/limit-window`, with `sub-window`, or with both. The result counts recordings: one is identical or it is not.

### Building a group

1. Build an address, run the part that is about it, read the first differences, repeat.
2. When the group is complete, add a line to `tools/replay/src/must-pass.ts`. From then on `panel check` replays it and is red when one of its recordings is different.
3. A setting of the old configuration that the feature reads gets its new name in the last table of `configuration.md`: a key such as `PANEL_NODE_API`, or the name of the database setting. The replay reads that table. Until the name is there, recordings that change the setting "cannot be set up". For a key that the table does not have, add its place in `tools/replay/src/new-panel.ts`.

`panel status` shows how many recordings were identical when each whole group was last sent at this commit.

### Reading its output

```
mod_mu-read/users/node-3: node 3, one of each kind
  body at data[2].node_speedlimit (byte 250)
    same until  …0-0000-4000-8000-000000000002"},{"id":3,"node_speedlimit":10
    old panel   0,"passwd":"canary-passwd-3","uuid":"ca9a4700-0000-4000-8000…
    new panel   1,"passwd":"canary-passwd-3","uuid":"ca9a4700-0000-4000-8000…
```

First the name of the recording and what it is about, then the first place where the two are different. `=== users/node-3` in `recordings/mod_mu-read/users.txt` has the request and the whole answer. All differences of all recordings are in `v2/.out/recordings.txt`.

- **`row user id=2, column u`**: both changed the row, but not to the same value. "The new panel added it, the old one did not" is a row that should not be there.
- **`cannot be set up`**: the new panel has no such setting or program yet, so nothing was sent.
- **`the panel's log`**: what the new panel wrote about an error of its own while it answered.
- **`it starts from what … leaves`**: the recording before it in the same chain is different already. Look at that one first.

### What is compared less strictly

`tools/replay/src/less-strict.ts` is the only place where that can be said, with a reason for each entry. The result says how many recordings it was about. An entry is of one of two kinds:

- **`status`**: only the kind of the answer matters, such as that it failed. Its headers and its body are not looked at, and `rows` says whether the changed rows are.
- **`instead`**: the new panel does something else on purpose. The entry says which answer and which rows, and both are compared in full, like a recording. So the refusal does not pass where the file has to come, and what the old panel did is a difference. Use this kind wherever the right answer is known.

An entry is about every recording with a certain word in its line `shows` and a certain status. With `name` it is about one recording alone.

An entry that no recording needs makes `panel check recordings` fail. Do not add one to get a pass: it is a decision of whoever gave you the task.

### Is the replay itself right?

```sh
v2/bin/panel check recordings all --test-server            # every one must be identical
v2/bin/panel check recordings all --test-server=body-byte  # finds that one byte; a wrong name prints all faults
```

The test server answers straight from the recordings and makes the recorded changes in the database. It is a program like the panel and is started in the same way. It is not told which recording is meant: it finds it from the request, the clock, the settings and the rows it sees, so a state that is not as recorded is noticed. `src/test-server/faults.ts` lists what it can do wrong, one thing at a time. `panel check unit` tries every fault, and a sample of the recordings without one.

After a change to the replay, run the first command.

### Good to know

- What the panel does after it has answered is not part of that recording. A row written later shows up at the next recording, or at the end, when the whole database is compared with the data it started from.
- A panel that remembers settings or rows in its memory: the replay changes them in the database while the server runs. An answer from its memory is then a difference.
## The limits of `/mod_mu`

Two limits hold for a minute: `rate_limit_webapi_ip` is how many requests an address may send, and `rate_limit_webapi` how many may bear the same key. These are the rules, each with the recordings that show it. `counted` lines in them say what was counted for whom.

| Rule | Recordings |
| --- | --- |
| What a limit refuses is answered like a wrong key: 401, `Invalid request.` | `mod_mu-read/limits/address-2`, `mod_mu-read/limits/key-2` |
| The address is looked at first. A request that it may not send counts for nobody: not for the address again, and not for the key | `mod_mu-read/limits/address-2`, `mod_mu-read/limits/address-3` |
| Each address has a count of its own, and all of them share the count of the key | `mod_mu-read/limits/address-4`, `mod_mu-read/access/limit-other-address` |
| Then the key is looked at. A request that is over the limit of the key has counted for its address already, and does not count for the key | `mod_mu-read/limits/key-2`, `mod_mu-read/limits/key-3` |
| A wrong key is counted like the right one, for the address and under what was sent as the key. So the right key loses nothing by it | `mod_mu-read/limits/wrong-key-1`, `mod_mu-read/limits/wrong-key-3`, `mod_mu-read/limits/wrong-key-4` |
| Markup is taken out of the key before it is counted, and not before it is compared. The new panel leaves it in, see `differences.md` | `mod_mu-read/limits/key-cleaned-1`, `mod_mu-read/limits/key-cleaned-2` |
| All routes share the counts, GET, HEAD and POST | `mod_mu-read/limits/counted-1`, `mod_mu-read/limits/counted-2`, `mod_mu-read/limits/counted-3`, `mod_mu-write/limits/report-2` |
| Both limits come before every other question. So these count too: a request to another Host, one from an address that no node has, and one while `webAPI` is off | `mod_mu-read/limits/other-host-1`, `mod_mu-read/limits/unknown-address-1`, `mod_mu-read/limits/switched-off-1` |
| These do not count: a request without a key, one to a path that is not there (404), one with a method that the path does not have (405), and everything outside `/mod_mu`; `/sub` has limits of its own | `mod_mu-read/limits/not-counted-1`, `mod_mu-read/limits/not-counted-2`, `mod_mu-read/limits/not-counted-3`, `sub-request/limits/nodes-1` |
| The minute of a count begins with its first request and ends 60 seconds later. Then everything in it is forgotten at once, however new it is | `mod_mu-read/limit-window/minute-1`, `mod_mu-read/limit-window/minute-5` |
| Nothing makes that minute longer: no request that counts, and none that is refused | `mod_mu-read/limit-window/minute-2`, `mod_mu-read/limit-window/minute-4`, `mod_mu-read/limit-window/minute-5` |
| Each count has a minute of its own | `mod_mu-read/limit-window/minute-3`, `mod_mu-read/limit-window/minute-7` |
| With `enable_rate_limit` off nothing is counted | `mod_mu-read/access/limit-off` |
| A limit of 0 does not switch it off: every request with a key fails | `mod_mu-read/limits/zero-1` |

`mod_mu-read/limit-window` waits for 61 seconds in all, when it is recorded and when the new panel is asked. The replay sends the others beside it, so the group `mod_mu-read` takes about that long. The test server does not count, and gets everything at once.

## The size of a probe report

`POST /mod_mu/nodes/{id}/tcp-probe` takes a body of 32,768 bytes. With many targets it may be longer: 1,024 bytes, and 1,024 more for each target, when that is more, so from 32 targets on. All targets count, those of the other groups as well. One byte more is refused with 413, before anybody reads what is in it.

- `mod_mu-write/probe-report/body-longest`, `mod_mu-write/probe-report/body-too-long`: 18 targets, so 32,768 bytes
- `mod_mu-targets/probe-report/longest`, `mod_mu-targets/probe-report/too-long`: 32 targets, one of them in the group of this node, so 33,792 bytes

## The recordings of `/sub`

The data has a **theme** for each thing to look at: an option of a node, a kind of name, a way through a decision. A theme is a group of nodes and one customer who sees them and nothing else, so its answer is short, and the name of each node says what is special about it. The theme with the number 214 has the nodes 21401, 21402 and so on, and the customer 20214. `subscriptions/options.ts` has the options that the old code reads, each there, missing, empty and of the wrong type; `themes.ts`, `names.ts` and `entry.ts` have the rest; `people.ts` has customers who look at a theme in another way.

A theme is one recording in each format that writes nodes in its own way: clash, stash and surge. cmfa and calsh-hako put the nodes of clash into another profile, so they have a few. Most recordings of clash and stash replace the panel's own profile, which is long and always the same, by one of a few lines; the `config` lines say so. `whole-profile-*` have the real one.

Some rules that are easy to miss, each with the recordings that show it:

| Rule | Recordings |
| --- | --- |
| A REALITY private key may be written with `-` and `_`, or with `+` and `/`, and with or without `=` at its end. The public key that the panel works out from it is the same each time, written with `-` and `_` and without `=` | `sub-clash/clash/reality-keys`, `sub-surge/surge/reality-keys` |
| `allow_insecure` of Hysteria 2 and TUIC counts in Surge alone. For Hysteria 2, Clash and Stash always say `skip-cert-verify: false`; for TUIC they say nothing | `sub-clash/clash/unread-insecure`, `sub-clash/stash/unread-insecure`, `sub-surge/surge/hysteria2-allow-insecure`, `sub-surge/surge/tuic-allow-insecure` |
| Shadowsocks has the port of the customer, whatever ports the node has in its settings. Every other kind has the port of the node, Shadowsocks 2022 too | `sub-clash/clash/unread-ports`, `sub-surge/surge/unread-ports` |
| A kind reads only its own options. `sni` does not count for VLESS, TUIC and Hysteria 2, not even without `host`; for Trojan and VMess it counts in Surge | `sub-clash/clash/unread-options`, `sub-surge/surge/unread-options` |
| In Surge, `http` as the type in `header` keeps VMess and VLESS out only over tcp. Over ws it does not count | `sub-surge/surge/unread-header`, `sub-surge/surge/vmess-header` |
| The cipher of Shadowsocks is the one of the customer. A `method` in the settings of the node does not count, whatever it is | `sub-clash/clash/unread-method`, `sub-clash/stash/unread-method`, `sub-surge/surge/unread-method` |
| VMess and VLESS without `security` are written without TLS, also when there are `reality-opts`. Without `network` they go over tcp, also when there are `ws-opts`; for VMess, Clash and Stash then say `network: ""` and write the `ws-opts` all the same | `sub-clash/clash/left-out`, `sub-clash/stash/left-out`, `sub-surge/surge/left-out` |
| Hysteria 2 hides its traffic only with a password for it. Without one, nothing is said about `gecko`, not even its sizes | `sub-clash/clash/hysteria2-no-password`, `sub-clash/stash/hysteria2-no-password` |
| In Surge, a text is a yes only if the word stands alone: `not on` and `on or off` are no. A vertical tab around it does not count | `sub-surge/surge/switch-words` |
| The options of a plugin may be one text. What follows the first `=` is the value, with every other `=` in it, so `obfs=http=1` is no mode and the node is left out | `sub-surge/surge/plugin-equals` |
| The key of an entry group is a whole number without anything around it: `x1`, `1x`, `01` and `1.0` are no groups | `sub-request/entry-groups/groups-keys` |
| Without a shared address no node moves to an entry, also not one whose own address is empty | `sub-request/entry-groups/no-address-at-all` |
| A node moves to an entry or stays because of the options that its own kind reads. An empty `sni` does not keep VLESS, and `network` does not keep Hysteria 2 | `sub-clash/clash/entry-unread` |
| `subscribe_log` and `notify_new_subscribe` are off when the table has no row for them | `sub-request/log/setting-missing`, `sub-request/log/notify-setting-missing` |

### The limits of `/sub`

Two limits hold for a minute here as well: `rate_limit_sub_ip` is how many requests an address may send, and `rate_limit_sub` how many may bear the same token. They count for themselves; nothing of `/mod_mu` counts for them.

| Rule | Recordings |
| --- | --- |
| What a limit refuses is answered like an unknown token: 200, with `"ret":0` in the body | `sub-request/limits/address-2`, `sub-request/limits/token-2` |
| The address is looked at first. A request that it may not send does not count for the token | `sub-request/limits/order-2`, `sub-request/limits/order-3` |
| Then the token is looked at. A request that is over the limit of the token has counted for its address already, and the next customer at that address may be refused because of it | `sub-request/limits/token-refused-2`, `sub-request/limits/token-refused-3` |
| A token counts for its customer in the new panel, in whatever letters it was sent, see `differences.md` | `sub-request/limits/token-6` |
| HEAD counts like GET | `sub-request/limits/head-1`, `sub-request/limits/head-2` |
| A request with an unknown token counts for the address, and so does one with the token of a banned customer | `sub-request/limits/address-counts-3`, `sub-request/limits/address-counts-4`, `sub-request/limits/address-counts-6` |
| These do not count: a request to another Host, one for an unknown format, one with a method that is not allowed (405) | `sub-request/limits/address-counts-1`, `sub-request/limits/address-counts-2`, `sub-request/limits/method-1` |
| The minute of a count begins with its first request and ends 60 seconds later, as for the nodes. Then everything in it is forgotten at once, however new it is, and nothing makes it longer: no request that counts, and none that is refused | `sub-window/limit-window/minute-2`, `sub-window/limit-window/minute-3`, `sub-window/limit-window/minute-4`, `sub-window/limit-window/minute-5` |

`sub-window` waits for 61 seconds, like `mod_mu-read/limit-window`. It starts from the data of the nodes for that reason: the replay sends side by side what starts from the same data, so both minutes pass together.

## Recording

```sh
v2/bin/panel reference coverage                               # everything, into v2/.out/recordings, and what it covers
v2/bin/panel reference record mod_mu-write                    # one group
v2/bin/panel reference record all --seed 7                    # other data
v2/bin/panel run --pull v2/.out/recordings -- true            # bring them here
cp -R v2/.out/recordings/. v2/recordings/                     # take them over
```

Take over a `coverage.txt` only from `reference coverage`. `checksums.txt` belongs to the recordings beside it; for a group that you did not record, it has the checksums that are in `v2/recordings`. `reference record --reuse` uses the panel that is up, which saves the start while you write cases.

Two checks look after the files.

**`v2/bin/panel check recordings`**, without a name behind it, is part of every `panel check` and runs without the old panel. It compares:

- each recording, from its first line to its last, with its checksum in `checksums.txt`. So every byte counts: request, answer, headers and changed rows. A recording that is not listed fails, and so does one that is listed and not there;
- what the case says with what the recording says: the request with its headers and its body, or the words of the job, the clock, the zone, the settings, the client, the start, `about` and `shows`. A request that is made from an earlier answer is made again from the recorded one;
- each name in `shows` with the recording that bears it, where the recording can tell: by what was asked, what came back, which rows changed, and the row of the data that the request is about. `src/labels.ts` has a rule for each such name; `labels.test.ts` lists the names that only a person can judge;
- the first lines of each file with the commit, the seed, the data that the generator makes now, and `versions.json`;
- `coverage.txt` with the checksum in it, and with `not-covered.txt`;
- every address and name in a recording with the list of what is made up. Those that stand in the old panel's own fixed texts for the customers' apps are accepted, here and in the check `private`, exactly as they stand there and only below `v2/recordings`; `checks/private/old-texts.ts` names the five files.

It also fails for a case without a recording, a recording without a case, a line of `src/required.ts` that no recording shows, and a file that nothing makes.

What it cannot know is whether the old panel really answers so. Whoever changes a recording and its checksum together, or takes over a recording made on a wrong panel, is found only by the other check.

**`v2/bin/panel host v2/tools/reference/check-recordings.sh`** asks the old panel. It records everything twice from nothing, on two panels at the same time, and compares every byte of the two with each other and with `v2/recordings`. It takes three minutes, two of which are the waits in `mod_mu-read/limit-window` and `sub-window`, and it is not part of `panel check`. With a seed behind it, it does the same for other data, which it can only compare with itself. Another seed changes which of its nodes are hidden, which have an address of their own, which of its customers is an administrator, and all their values; the requests for these nodes, from these addresses and about these customers follow the data. Run it after a change to a case, the recorder, the generator or the reference panel.

## Reading a difference

Never change a recording by hand: `checksums.txt` no longer fits then. When one is different after recording again, one of these changed: the case (`about`, `request`), the generator (`dataset` in the first lines, and then usually much more), the reference panel (`version`), or something in it depends on time or chance, which is a mistake of the recorder. `git diff v2/recordings` shows the lines; `=== ` above them is the case.

## Adding a case

1. Add an entry to a file in `src/groups/<group>/`: a name that will stay, `about`, `shows`, and `request`. Use `ask` for a GET and `report` for a POST. A request can use an earlier answer of the same file, as `etag.ts` does. `follows: true` starts from what the case before it left. A setting that is `null` in `settings` has no row in the table.
2. Data that is missing goes into `tools/dataset`, under a number that was never used. For `/sub`, that is a theme, and it is recorded without a case of its own. New data changes the checksum, so every group of the same `size` is recorded again.
3. A new kind of case that must not get lost gets a line in `src/required.ts`, and a rule in `src/labels.ts` if a recording of it can be told from others.
4. Record, read what came out, and take it over.

A new group is a folder with a `group.ts` and one line in `src/groups/index.ts`. More of the old code to cover is one line in `coverage/scope.txt`: a folder, or a file with the functions that are used.
