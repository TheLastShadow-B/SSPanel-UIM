# Recordings

A recording says what the old panel did with one request: what it answered, byte for byte, and which rows of its database changed. The new panel is built against these files; nobody has to run PHP for that.

| Where | What |
| --- | --- |
| `recordings/<group>/<file>.txt` | the recordings: `mod_mu-read` and `mod_mu-write` for the nodes; `sub-clash` (clash, stash, cmfa, calsh-hako), `sub-surge` and `sub-request` (all that surrounds a profile) for the customers' apps; `jobs`, which has one small example |
| `recordings/coverage.txt` | which lines of the old code ran while recording |
| `recordings/not-covered.txt` | why the other lines did not run; written and reviewed by hand |
| `tools/dataset` | the made-up data that every recording starts from, made from a seed. `nodes.ts` and `customers.ts` say what each number stands for; the database says it too, in `node.name` and `user.remark`. For `/sub` it makes other data, in `subscriptions/`: see below |
| `tools/dataset/src/canaries.json` | what every made-up password, key and token looks like, so that a scan finds one that got out |
| `tools/reference/recorder` | the recorder. Its cases are in `src/groups/`, its seed is in `seed` |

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

- **`size`** in the first lines says which data it was made from: `makeDataset(seed, size)` gives it. `small` is for the nodes, `sub` for the customers' apps.
- **`shows`** names cases of `src/required.ts`. Each of them needs at least one recording.
- **`clock`** is the moment on every clock of the panel. It stands still.
- **`config <name>`** and **`setting <name>`** are there when a setting of `config/.config.php` (as JSON) or of the table `config` is not the usual one.
- **`start`** is `dataset`, with nothing counted for the rate limits yet, or `after <name>`: the database and the limits are as the recording before left them.
- **`client`** is the address that the request comes from. **`times 120`** means that the same request was sent so often, and every answer was this one.
- **A request** goes to the panel over a plain socket, exactly as it stands here: no library mends the method, the address or a header on the way. What the web server refuses before the panel sees it is not recorded.
- **`header`** lines of an answer are sorted by name. `src/headers-left-out.json` lists those that are left out, each with its reason. `Content-Length` of a request is left out too: it follows from the body.
- **A body** has a line for each piece: `> text`, `| text` with a line break after it, `% text` with bytes written as `%0D`. Put together, the pieces are the exact bytes. Long JSON is cut after commas and brackets, so that a difference is one line.
- **Changes** are `added`, `changed` or `removed`, with the table and its key, then `-` before and `+` after. A value is `= text`, `% text` with `%XX`, `is empty` or `is null`: the text that MariaDB prints. `changes nothing` stands alone.
- **A job** has `job <words after php xcat>` and `exit <code>` instead of the request and the answer. Mail that it queues is an added row of `email_queue`.

Read them in code with `readFile` from `@panel/recorder`.

## The recordings of `/sub`

The data has a **theme** for each thing to look at: an option of a node, a kind of name, a way through a decision. A theme is a group of nodes and one customer who sees them and nothing else, so its answer is short, and the name of each node says what is special about it. The theme with the number 214 has the nodes 21401, 21402 and so on, and the customer 20214. `subscriptions/options.ts` has the options that the old code reads, each there, missing, empty and of the wrong type; `themes.ts`, `names.ts` and `entry.ts` have the rest; `people.ts` has customers who look at a theme in another way.

A theme is one recording in each format that writes nodes in its own way: clash, stash and surge. cmfa and calsh-hako put the nodes of clash into another profile, so they have a few. Most recordings of clash and stash replace the panel's own profile, which is long and always the same, by one of a few lines; the `config` lines say so. `whole-profile-*` have the real one.

## Recording

```sh
v2/bin/panel reference coverage                               # everything, into v2/.out/recordings, and what it covers
v2/bin/panel reference record mod_mu-write                    # one group
v2/bin/panel reference record all --seed 7                    # other data
v2/bin/panel run --pull v2/.out/recordings -- true            # bring them here
cp -R v2/.out/recordings/. v2/recordings/                     # take them over
```

Take over a `coverage.txt` only from `reference coverage`. `reference record --reuse` uses the panel that is up, which saves the start while you write cases.

Two checks look after the files:

- `v2/bin/panel check recordings` runs without the old panel. It reads every file, compares it with the cases and the generator, and looks for names and addresses of the real world. Those that stand in the old panel's own fixed texts for the customers' apps are accepted, here and in the check `private`, exactly as they stand there and only below `v2/recordings`; `checks/private/old-texts.ts` names the five files.
- `v2/bin/panel host v2/tools/reference/check-recordings.sh` records everything twice from nothing, on two panels at the same time, and compares every byte. It takes a minute and a half. With a seed behind it, it does the same for other data. Run it after a change to the recorder, the generator or the reference panel.

## Reading a difference

Never change a recording by hand. When one is different after recording again, one of these changed: the case (`about`, `request`), the generator (`dataset` in the first lines, and then usually much more), the reference panel (`version`), or something in it depends on time or chance, which is a mistake of the recorder. `git diff v2/recordings` shows the lines; `=== ` above them is the case.

## Adding a case

1. Add an entry to a file in `src/groups/<group>/`: a name that will stay, `about`, `shows`, and `request`. Use `ask` for a GET and `report` for a POST. A request can use an earlier answer of the same file, as `etag.ts` does. `follows: true` starts from what the case before it left.
2. Data that is missing goes into `tools/dataset`, under a number that was never used. For `/sub`, that is a theme, and it is recorded without a case of its own. New data changes the checksum, so every group of the same `size` is recorded again.
3. A new kind of case that must not get lost gets a line in `src/required.ts`.
4. Record, read what came out, and take it over.

A new group is a folder with a `group.ts` and one line in `src/groups/index.ts`. More of the old code to cover is one line in `coverage/scope.txt`: a folder, or a file with the functions that are used.
