# Faults of nodes

The worker (`apps/worker`) finds out which nodes are broken, where, and since when. It keeps every fault, and tells the operator once on Telegram when it begins and once when it is over.

What it goes by are real connections. **Watchers**, programs in several places, use every node as a customer does, every 30 seconds, through each of its entries, and write down how far they got. The worker puts their results together with the check-ins of the nodes and the measurements of the carriers. A question from a node to the panel proves only that the node can reach the panel, and not that a customer can use it.

The watchers and the address they report to are not built yet. Until they are, the worker knows only the check-ins.

| Where | What |
| --- | --- |
| `packages/core/src/health/` | the rules: what a row of failures is, where a fault is, when it begins and ends. Pure: no SQL, no system time |
| `packages/db/migrations/0011-health.sql` | the tables, with a comment for each column |
| `apps/worker/src/health/` | a round: `reading.ts` reads, `round.ts` decides and stores, `telling.ts` says who hears what, `words.zh.ts` has all words, `tidy.ts` removes what is old |
| `apps/worker/src/telegram/` | sending: `telegram.ts` one request and what became of it, `sender.ts` the line of messages |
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
| `watcher/watcher:2` | the watcher says nothing, or it speaks and tests nothing, or nothing at all works from there and it does elsewhere |
| `watcher/watchers:all`, `watcher/watchers:china` | every watcher is switched off, or every one in China |
| `watcher/node:7` | only a watcher outside of China does not reach the node |
| `page/page:1` | one of the two pages that the watchers fetch comes through no node, and the other one does |
| `panel/node:7` | the node does not check in, and is not known to be dead |
| `panel/panel` | no node checks in any more |

- **A watcher is there to test nodes, and speaking is not testing.** One that speaks and has brought no result for three minutes, while a node that customers can see checks in, is a fault: perhaps it was given an empty list, or its customer has expired. Only a connection that works ends a fault of a watcher, and not that it speaks again.
- **What is not known is never a fault of a node, and never fine.** A result counts for three minutes. While nobody tests a node that was dead for everybody, its fault stays open, and a reminder says that its state is not known.
- **A fault takes in those that it explains.** They end with the reason `taken_in`, and nothing is said about it. A node that fails through an entry that is dead is one of the nodes _affected_ by it, and has no fault of its own.
- **Hidden nodes, and nodes that never checked in, have no faults.**
- **Watchers do not test everything in the same second**, so results are compared by the time for which each holds (`compare.ts`). One that was made before the last change began is outdated, and is waited for, until 35 seconds after that change at most. The same is true when an entry or a watcher comes back: a node that was not tested since then is not blamed.
- **Nobody waits for ever.** A node can fail and be good again each time before the other watchers have come round. It is waited for during 30 seconds altogether (`health_held`), and after that the last results of the others count as they are. That counts only while the same trouble lasts: it begins anew when a fault of the node is open, and when nothing about it was undecided for 75 seconds, which is two rounds and a little more. What becomes a fault then began with the first failure of that trouble. The price: a node that fails in one round of three or four from one of two watchers outside of China, while another one in China gets through, is never waited for long enough, so that is no fault and nobody is told.
- **A recovery is only told when somebody saw it.** When something failed from some watchers only (`china`, `watcher/node:7` and `entry/node:7`), it worked for the others all the time, so they cannot say that it is over. Those that saw it can, and they are in `detail.watchers`:
  - All of them test it again, and it works: it is over. As long as one of them has said nothing since it works again for another one, it is not, because it may be silent already.
  - One of them says nothing about it, because it is silent or tests nothing: nobody knows (`unseen`). The fault stays open, without reminders; the watcher has a fault of its own. When it is back and it still fails, the same fault goes on, without a new message, and that does not count as coming and going. When something fails in another place meanwhile, which takes in the first fault, that one is not over before the silent watcher has had its say either.
  - It has said nothing about it for an hour, or is switched off or deleted: then those that are left decide. When none is left, the fault ends with the reason `not_watched`, and the words do not say that it works again. While the worker itself could hear nobody, the hour does not run.
- **A fault never ends before it began.** The table takes none that does.
- **What works for a minute and fails for a minute is one fault that goes on.** Two good rounds fit into half a minute, so an end needs a minute of good news as well (`steady` in `times.ts`). Only results count for that, and not the time since the first one: it can have failed again since the last one. With rounds of 30 seconds it is usually the third good round that ends a fault. The operator hears of the end at most about two minutes after it works again, and the time to the first message is not touched.
- **With one watcher in China** nobody can tell whether its own network is broken or all nodes are blocked there. It is a fault of the watcher, and the message says that it may be the nodes. A second one in China decides it.

## Times

They all stand in `times.ts`.

| What | How long |
| --- | --- |
| a round of the watchers | 30 s; what fails is tried again 5 and 15 s after it failed first |
| one try | 8 s at most, and then it has failed |
| a fault | three failures in a row |
| over | two good rounds, each with news of its own, and 60 s between the first good result and the last one |
| no check-in, no word from a watcher, or a watcher that tests nothing | 3 minutes, counted from when the worker began to listen |
| a watcher that saw a fault and says nothing about it any more | it is waited for during an hour, and then it does not count any more |
| comes and goes | the fourth time within an hour: one message, and none until an hour was quiet |
| a reminder | after 30 minutes, then every 6 hours |
| a mute, and a watcher that is switched off | 30 days at most |
| silence cannot be judged, or Telegram takes nothing | after 5 minutes the log says so loudly |
| Telegram is asked again, whatever it says | after 10 minutes at the latest |
| a round of the worker | every 15 s, never two at once |

### 90 seconds from the death of a node to the message

Nobody knows when a node dies, so the worst case counts: it dies just after a good try, and every try after that takes as long as it may.

| What | Alone | While something else begins to fail |
| --- | --- | --- |
| the next round of the watchers begins | 30 s | 30 s |
| the first try fails | 8 s | 8 s |
| the third one begins 15 s later and fails, or the message waits for the rest | 15 + 8 s | 35 s |
| the worker comes round | 15 s | 15 s |
| **together** | **76 s** | **88 s** |

**So the round of the watchers has to be 30 seconds.** The round and the limit of a try are bound to each other: with tries of 8 seconds, a round of 31 seconds is the longest that fits, and a shorter one always does. A minute does not fit: it took up to 105 seconds alone. Whoever changes a time sees in `times.test.ts` whether the sum still holds, and `panel check health` measures both cases with a worker and a database: 75 and 87 seconds. It prints the longer one. On top comes what no rule can shorten: the way of a result from the watcher into the database, and the answer of Telegram.

This holds for what the watchers find. Somebody who only falls silent, be it a node that does not check in or a watcher, is told about after 3 minutes.

### Silence

The worker counts silence only while it listens itself. After more than a minute without a round, because the worker or the database was away or the clock was moved, it begins to count anew (`listening.ts`). So nobody is blamed for a silence in which nobody could be heard. Nor does anybody count as heard because of it: a watcher that was silent before is silent afterwards.

When the rounds are so far apart that the count begins anew again and again, nobody who falls silent is noticed. After five minutes of that the log says so with the level `error`, and again every hour, and the address of the faults says `notices_silence: false`.

### One clock

The API stamps the check-ins, and the worker compares them with its own time. **Both need the same clock**, so they run on one machine, or on machines whose clocks are kept right (NTP). When the clock of the worker is more than half a minute behind, check-ins lie ahead of it and count for nothing, and it tells that nodes do not check in, while all is well. The log says it before that, with the level `error`, when a check-in lies more than 15 seconds ahead: `the clocks of the API and the worker differ`. It can also say so once when the clock was set back, and then it is over within a minute. When the clock of the worker is two minutes or more ahead, every node looks silent, and that cannot be told from real silence.

## What is told

- **Stored first, sent afterwards.** A message is stored in the transaction that changes the fault. Whatever happens to the worker, it is neither lost nor about something that did not happen.
- **What breaks together is one message.** While something else has failed and is not certain yet, a message waits until 35 seconds after the first failure, which is a round of the watchers and a little more (`wait` in `times.ts`). What is found later than that is a second message. Nodes that die together are one message at most moments, sometimes two, and seldom three, by where in their round the watchers were. That is the price for 90 seconds; an entry is always one message, however many nodes are behind it.
- **The end answers the first message**, with from when to when. When several were told together, it says which of them are still broken.
- **A node that was hidden or deleted, or that nobody watches any more** who saw it fail, ends with words that do not say it works again: `不再监测 … 故障没有确认恢复`.
- **Nobody is reminded** of a fault that those who saw it say nothing about for now, or of one that has just begun to work.
- **A page is never told**, because the nodes are fine.
- **That the last watcher is switched off**, or the last one in China, is told once, without reminders.
- **Muted** (`health_mute`): the fault is kept, and nothing new is told about it, neither its begin nor a reminder. When the mute ends and the fault is still open, it is told then. **The end of a fault that somebody was told about is told all the same**, also during the mute: it answers a message that was sent, and otherwise the last word about the node would be that it is broken. The table takes no mute without an end and none that is longer than 30 days. Nothing makes mutes yet; that comes with the page.
- **Names are data.** Messages are plain text, never Markdown or HTML, and `plain()` keeps a name on one line and takes out what cannot be seen.

## Who is told

The bot is the one in the setting `telegram_token`, and the chat is in `telegram_operator_chat`. **`telegram_chatid` is the group of the customers.** A fault is never told there, also not when nothing else is set.

The chat is given by its **number**, such as `-1001234567890`, and never by its `@name`, because a name and a number can be the same chat and only Telegram knows. So these are refused, as if the setting were empty:

- `telegram_operator_chat` is no number.
- It is the same number as `telegram_chatid`.
- `telegram_chatid` is set and is no number. Then nobody can tell whether both are the same chat, and it is `telegram_chatid` that has to be changed.

To find the number of a chat, add the bot to it and write `/ping` there. While the old panel runs, its bot answers with the number behind `Group ID is`, unless `telegram_group_quiet` is on. Without the old panel, ask Telegram's `getUpdates` for it after that; the number stands in `message.chat.id`. Telegram refuses this question as long as the bot has a webhook, which is how the old panel hears of messages.

When one of the settings is missing, empty or not what it has to be, nobody is told. That is never silent:

- **The log** says it once at the start, whether or not anything is broken: `nobody is told of faults`. Whenever something could not be told because of it, it says `nobody hears of faults` with the level `error` and the numbers of the faults or messages: once for each when it begins, when it is over and when a message waits, and again every six hours while it is so.
- **The address of the faults** says `is_anybody_told: false`, and in `settings_to_mend` which settings it is. The page has to show it.
- **Nothing counts as told.** No message is stored for a fault, and one that waits already goes on waiting. So as soon as the settings are good, the operator hears of every fault that is still open, and of the end of those that somebody was told about before.

**Mail is to be the second way**, and the panel cannot send any yet (M10). Its place is the class `Unheard`: both cases in which it is needed come there, `missed` when nobody is set on Telegram and `away` when Telegram has taken nothing for five minutes. The comment there says what else has to change.

## Sending

`sender.ts` sends one message after the other, the oldest first, in a loop of its own, so a slow Telegram does not hold up a round.

| Answer | What happens |
| --- | --- |
| 429 | nothing is sent for as long as it says, but for 10 minutes at most: it can ask for a whole day |
| 400 | this message waits longer and longer, from a minute up to an hour, and the others go on |
| the request went out, and no answer came back, or one that is none of Telegram, such as the page of a gateway | the message is **in doubt**: nobody knows whether Telegram took it, and every further try can be one more copy. It waits by rules of its own, see below, and Telegram is asked who the bot is (`getMe`), which changes nothing |
| everything else, also a connection that cannot be opened | nothing is sent for 15, 30, 60 and then 75 seconds |

The third row is why the request is made with `node:http` and not with `fetch`, which does not say whether a request had left when it failed. **The question decides who is at fault:**

- **It is not answered either: Telegram is away.** Nothing is sent for 15, 30, 60 and then 75 seconds, as in the last row, and then it is asked again. As soon as it answers, every message in doubt hurries. So whatever waited is out within two minutes after Telegram is back.
- **It is answered: it is about this message.** The others go on. When one of them goes out, those in doubt hurry too, in the same transaction.

### How long a message in doubt waits

Nobody can tell a message that is lost from one that arrived and whose answer is lost. Waiting long makes the first one late, and trying often brings copies of the second one. So there are two rules (`line.ts`), and each message keeps its own count:

- **By itself** it is tried again after 1, 2, 4 and 8 minutes and then every 10 minutes, until an hour has passed since its answer was lost for the first time. From then on it is tried every 60 minutes. So after a trouble of up to an hour it is 10 minutes late at most, whatever `getMe` says, and it comes 10 times within that hour at most.
- **It hurries** when Telegram answers again or takes another message: then it is due as soon as its own last try is two minutes ago, which is at once for most. It does so three times within an hour at most (`hurried_at`). When the answers come and go, the same message would come every 15 seconds otherwise.

Together that is 13 copies in the first hour at most, when Telegram takes every message and every answer is lost, and one more for each later message about the same faults that waits for it. A message that Telegram refused (400) brings no copies and does not hurry.

**Messages about the same faults keep their order** (`line.ts`), because the last one that arrives is what the operator believes. So the end of one fault waits for the message that told of it together with others, and for the end of another one before it. A message that something newer waits for is tried once more at once, and not only when its own wait is over.

No message is given up, and none is removed while it waits. There is one exception: when a message or a reminder failed by itself and **every** fault in it has ended meanwhile, only the ends are sent. They tell everything, and the old message after them would say that a node is broken when it works again. While one of its faults is still open the message goes out first, because nobody would hear otherwise where that one breaks and how many customers it concerns.

When the operator has heard nothing for five minutes, the log says so with the level `error`, and again every hour: `nobody hears of faults: Telegram takes no message`. Every round of sending decides about that, also one that tries nothing because it has to wait.

## Two workers, and a worker that dies

The database decides, so a second worker that somebody starts by mistake does no harm:

- A round locks the row of `health_round`. The other worker waits, and then finds everything done. `open_name` has a unique key besides.
- Sending locks the row of `health_sender` until the result is noted. The other worker does not wait for it and goes on.

A message can come twice only when nobody could note that it went out: the worker was killed in that moment, the answer of Telegram was lost, or the database went away and the worker ended before it came back. As long as the worker lives, it remembers everything that it has sent and could not note, and notes it later.

## Switching a watcher off

A watcher has no switch that stays off. `off_from` and `off_until` in `health_watcher` say from when until when nobody waits for it, and what it says meanwhile does not count. The table takes none that is longer than 30 days. After that time it is waited for again and has three minutes to speak. To switch it on earlier, set `off_until` to the present, and not to NULL. To be rid of it, delete its row.

A fault that it had ends without the words that it works again, and so does a fault of a node that nobody saw but this watcher. When no other watcher is left, or none in China, that is a fault of its own, because then nobody tests the nodes from there.

## What a watcher has to write

For whoever builds the address that they report to:

- One row in `health_result` for each watcher, node and entry. Make it with `countAttempt`, from the row before and the new attempt; it knows when a row of failures is broken by a silence.
- `entry` is the address that was tried. Try every address of a name, not only the one that it happens to give. When the name led to none, it is the name.
- `round` is the time at which the round began, one every 30 seconds of the panel's clock (`healthTimes.round`). It tells one good round from the next, so a second try in the same round has the same number.
- A try ends after 8 seconds at the latest (`healthTimes.attempt`), with both pages. What has brought none by then has failed. `tested_at` is when it ended, and not when it began.
- What fails is tried again 5 seconds after it failed first and 15 seconds after that first failure, or as soon as the try before it has ended. A round that begins meanwhile does not open a second connection for the same node and entry.
- A watcher should be through with everything in the first 15 seconds of its round, and try nodes with the same address right after each other. The closer together they are tried, the more often what breaks together is one message.
- All times are by the clock of the panel, and not by that of the watcher.
- `heard_at` of the watcher, whenever it says anything, also when it had nothing to test: then the operator is told after three minutes that it tests nothing, and not that it is silent. Write no result that was not tested.
- A result is written as soon as it is there, and not at the end of the round. Every second until it is in the database comes on top of the 90.

## Testing

`v2/bin/panel check health` runs the tests of the three places as named cases; `cases.txt` names those that must be there, so add a line for a new one. `World` in `apps/worker/src/testing/` is what most of them use: it lets time pass second by second, with nodes that check in, watchers that test and try again, and workers that do their rounds, all through a real database. `TelegramStandIn` takes the messages; no test talks to the real Telegram. `load.test.ts` measures how long a round with 500 nodes takes and runs only here, not in `panel check unit`.
