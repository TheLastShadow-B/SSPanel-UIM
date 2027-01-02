# Faults of nodes

The worker (`apps/worker`) finds out which nodes are broken, where, and since when. It keeps every fault, and tells the operator once on Telegram when it begins and once when it is over.

What it goes by are real connections. **Watchers**, programs in several places, use every node as a customer does, once a minute, through each of its entries, and write down how far they got. The worker puts their results together with the check-ins of the nodes and the measurements of the carriers. A question from a node to the panel proves only that the node can reach the panel, and not that a customer can use it.

The watchers and the address they report to are not built yet. Until they are, the worker knows only the check-ins.

| Where | What |
| --- | --- |
| `packages/core/src/health/` | the rules: what a row of failures is, where a fault is, when it begins and ends. Pure: no SQL, no system time |
| `packages/db/migrations/0011-health.sql` | the tables, with a comment for each column |
| `apps/worker/src/health/` | a round: `reading.ts` reads, `round.ts` decides and stores, `telling.ts` says who hears what, `words.zh.ts` has all words, `tidy.ts` removes what is old |
| `apps/worker/src/telegram/` | sending: `telegram.ts` one request, `sender.ts` the line of messages |
| `apps/worker/src/unheard.ts` | what the operator should hear and cannot be told. **Mail goes in here** |
| `apps/api/src/features/faults/` | `GET /api/v1/admin/health/faults`, for the page of the operator |
| `packages/program/` | what both programs need: the configuration, the log, the start and the stop, and who is told (`faults/recipient.ts`) |

Start it with `node apps/worker/src/main.ts` in `v2/`. It needs the keys of the database, and nothing else has to be given (`configuration.md`). The local copy (`local-copy.md`) does not start it.

## Where a fault is

`diagnose` in `diagnosis.ts` gets everything that is known at one moment and says what is broken. A fault has a **place** and a **subject**; together they are its name, and only one of each name can be open.

| Name | When |
| --- | --- |
| `node/node:7` | nobody gets through to the node, from anywhere and through any entry |
| `entry/entry:<address>` | no node is reached through the entry, and one of them is through another; or several nodes have only this one |
| `entry/node:7` | some entries lead to the node and others do not |
| `china/node:7`, `china/entry:<address>` | it works from outside of China and not from inside |
| `watcher/watcher:2` | the watcher says nothing, or nothing at all works from there and it does elsewhere |
| `watcher/node:7` | only a watcher outside of China does not reach the node |
| `page/page:1` | one of the two pages that the watchers fetch comes through no node, and the other one does |
| `panel/node:7` | the node does not check in, and is not known to be dead |
| `panel/panel` | no node checks in any more |

- **What is not known is never a fault of a node, and never fine.** A result counts for three minutes. While nobody tests a node, its open fault stays open, and a reminder says that its state is not known.
- **A fault takes in those that it explains.** They end with the reason `taken_in`, and nothing is said about it. A node that fails through an entry that is dead is one of the nodes *affected* by it, and has no fault of its own.
- **Hidden nodes, and nodes that never checked in, have no faults.**
- **Watchers do not test everything in the same second**, so results are compared by the time for which each holds (`compare.ts`). One that was made before the last change began is outdated, and is waited for, for a minute at most. The same is true when an entry or a watcher comes back: a node that was not tested since then is not blamed.

## Times

They all stand in `times.ts`.

| What | How long |
| --- | --- |
| a round of the watchers | 60 s; what fails is tried again after 5 and after 15 s |
| a fault | three failures in a row |
| over | two good rounds, each with news of its own |
| no check-in, or no word from a watcher | 3 minutes, counted from when the worker began to listen |
| comes and goes | the fourth time within an hour: one message, and none until an hour was quiet |
| a reminder | after 30 minutes, then every 6 hours |
| a round of the worker | every 15 s, never two at once |

The worker counts silence only while it listens itself. After more than a minute without a round, because the worker or the database was away or the clock was moved, it begins to count anew (`listening.ts`). So nobody is blamed for a silence in which nobody could be heard.

## What is told

- **Stored first, sent afterwards.** A message is stored in the transaction that changes the fault. Whatever happens to the worker, it is neither lost nor about something that did not happen.
- **What breaks together is one message.** While something else has failed and is not certain yet, a message waits until a minute after the first failure. That leaves the operator hearing of it within 90 seconds; `panel check health` measures it. What is found later than that is a second message.
- **The end answers the first message**, with from when to when. When several were told together, it says which of them are still broken.
- **A node that was hidden or deleted** ends with words that do not say it works again.
- **A page is never told**, because the nodes are fine.
- **Muted** (`health_mute`): the fault is kept, and nothing is told about it, neither its begin nor its end. When the mute ends and the fault is still open, it is told then. The table takes no mute without an end and none that is longer than 30 days. Nothing makes mutes yet; that comes with the page.
- **Names are data.** Messages are plain text, never Markdown or HTML, and `plain()` keeps a name on one line and takes out what cannot be seen.

## Who is told

The bot is the one in the setting `telegram_token`, and the chat is in `telegram_operator_chat`. To find the number of a chat, add the bot to it and ask Telegram's `getUpdates`. **`telegram_chatid` is the group of the customers.** A fault is never told there, also not when nothing else is set.

When one of the two settings is missing, empty or not what it has to be, nobody is told. That is never silent:

- **The log** says it once at the start, whether or not anything is broken: `nobody is told of faults`. Whenever something could not be told because of it, it says `nobody hears of faults` with the level `error` and the numbers of the faults or messages: once for each when it begins, when it is over and when a message waits, and again every six hours while it is so.
- **The address of the faults** says `is_anybody_told: false`, and in `settings_to_mend` which settings it is. The page has to show it.
- **Nothing counts as told.** No message is stored for a fault, and one that waits already goes on waiting. So as soon as both settings are good, the operator hears of every fault that is still open, and of the end of those that somebody was told about before.

**Mail is to be the second way**, and the panel cannot send any yet (M10). Its place is the class `Unheard`: both cases in which it is needed come there, `missed` when nobody is set on Telegram and `away` when Telegram has taken nothing for five minutes. The comment there says what else has to change.

## Sending

`sender.ts` sends one message after the other, the oldest first, in a loop of its own, so a slow Telegram does not hold up a round.

| Answer | What happens |
| --- | --- |
| 429 | nothing is sent for as long as it says |
| 400 | this message waits longer and longer, up to an hour, and the others go on |
| everything else, or none in time | nothing is sent for 15, 30, 60 and then 120 seconds |

No message is given up. When the operator has heard nothing for five minutes, the log says so with the level `error`, and again every hour: `nobody hears of faults: Telegram takes no message`.

## Two workers, and a worker that dies

The database decides, so a second worker that somebody starts by mistake does no harm:

- A round locks the row of `health_round`. The other worker waits, and then finds everything done. `open_name` has a unique key besides.
- Sending locks the row of `health_sender` until the result is noted. The other worker does not wait for it and goes on.

A message can come twice only when nobody could note that it went out: the worker was killed in that moment, the answer of Telegram was lost, or the database went away and the worker ended before it came back. As long as the worker lives, it remembers what it has sent and notes it later.

## What a watcher has to write

For whoever builds the address that they report to:

- One row in `health_result` for each watcher, node and entry. Make it with `countAttempt`, from the row before and the new attempt; it knows when a row of failures is broken by a silence.
- `entry` is the address that was tried. Try every address of a name, not only the one that it happens to give. When the name led to none, it is the name.
- `round` is the time at which the minute began. It tells one good round from the next, so a second try in the same minute has the same number.
- All times are by the clock of the panel, and not by that of the watcher.
- `heard_at` of the watcher, whenever it says anything, also when it had nothing to test.
- A result may be written as soon as it is there. From the failure to the message it takes 20 seconds for the tries, up to 15 for the worker and, when several things break, until a minute after the first failure. What the watcher needs before its first try, up to a whole round, comes on top.

## Testing

`v2/bin/panel check health` runs the tests of the three places as named cases; `cases.txt` names those that must be there, so add a line for a new one. `World` in `apps/worker/src/testing/` is what most of them use: it lets time pass second by second, with nodes that check in, watchers that test and try again, and workers that do their rounds, all through a real database. `TelegramStandIn` takes the messages; no test talks to the real Telegram.
