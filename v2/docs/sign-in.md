# Signing in

`POST /api/v1/session` signs in, `GET` says who is signed in, `DELETE` signs out. The routes are in `apps/api/src/features/session`, the sessions in `src/sessions`, the passwords in `src/passwords`. `panel check sign-in` proves what stands here.

## Passwords

- The text in `user.pass` decides how it is read: bcrypt, argon2i, argon2id, or 64 hexadecimal digits, which are SHA-256 or SHA3-256 with `PANEL_PASSWORD_SALT`. `PANEL_PASSWORD_METHOD` has no say in it. Nothing is written to `user.pass`.
- What PHP says of a password is right: bcrypt looks at 72 bytes and stops at a NUL, the others look at everything. `packages/cli/src/checks/sign-in/hashes.txt` holds hashes that the old panel's code made; `make-hashes.php` next to it makes new ones.
- Read are bcrypt as `$2y$`, `$2a$` and `$2b$` with 4 to 16 rounds, argon2i and argon2id in version 19 with up to 256 MiB and 16 passes, and the two SHA kinds; not read are `$2x$`, the older crypt forms `$1$`, `$5$` and `$6$`, and argon2 beyond that, which the old panel never writes itself.
- A hash that cannot be read refuses like a wrong password, and the log names the account by its number.
- An email address is compared without regard to capitals and to spaces at its ends, and otherwise exactly. The database also takes é for e, so its answer is compared again.
- An unknown account gets the same answer as a wrong password. To take as long, it is checked against a hash as costly as that of some account.

## Limits

Failures count for 15 minutes, in Redis. Then the answer is 429 with `Retry-After`, for the right password too, and for an account that does not exist as well.

| Who tries | Limit |
| --- | --- |
| Anybody | 5 failures for one account from one address, 20 for one account, 50 from one address |
| Anybody, from the address of a node | the same, but 500 from the address, because many customers share it |
| A browser that is known to the account | 5 failures of this browser for this account, and 20 of all browsers together that are known to it. None of the others touch it |
| Everybody | 30 right passwords for one account, because each one costs a check |

- A network of 64 bits counts as one IPv6 address, because that is what one connection gets. An IPv6 address that carries an IPv4 address (`::ffff:0:0/96`, `64:ff9b::/96`) counts as that IPv4 address.
- A try holds its place in a limit while it is under way, so many at the same moment get no further. One that is refused only because of others that are under way hears to come again in 2 seconds.
- A success forgets the failures of that account from that address, or of that browser.
- Without Redis the answer is 503. Behind a web server `PANEL_TRUSTED_PROXIES` has to be set, or everybody shares one address and its limits; a line in the log says so once.

**Known browsers.** After a sign-in the browser gets the cookie `__Host-known` (`src/sessions/known-browser.ts`). It holds a random number for the browser and, for each of the last five accounts, a day and a mark, made with a key derived from `PANEL_KEY`. A mark fits one browser, one account and one day, says to nobody which account that is, and gives no access: it only decides which limits count. It counts for 180 days, in the browser and on the server, and each sign-in begins them anew. Signing out and a new password leave it; an account with a new email address is known again after the next sign-in. So nobody can lock out an owner who has been here before.

## Load

A check of a password is slow on purpose, about a quarter of a second, so `src/passwords/queue.ts` keeps them from taking the whole program:

- Two checks run at a time, and a third for known browsers alone. One of Node's four threads stays free for the rest. A check that has begun is never stopped.
- 12 tries wait for each of these places, so the last one waits about 3 seconds. Known browsers wait in a line of their own.
- **Whoever has done the least goes first**, among equals the one that was refused less often, and then the one that came first. Two things are held against a sender for 15 minutes: a wrong password, and coming again sooner than `Retry-After` said, or going away while waiting. A sender is a network, or all browsers together that are known to one account. For the address of a node a tenth counts. Every fourth turn is for the one that has waited longest, so nobody waits for ever.
- One person can have an IPv6 network of 48 bits, and with it 65,536 senders. So a tenth of what the others in its 48 bits did is held against a sender as well: all of them together get about as far as ten. What it did itself counts in full, and so decides among neighbours. No wider network counts, because that belongs to a provider with many customers; an IPv4 address has no neighbours, and a node answers only for itself. A known browser does not notice any of this.
- When the line is full, a newcomer with less held against it takes the place of the one with the most, who gets 503 `too_busy` at once. Otherwise the newcomer gets it. Nothing is counted then, and neither the database nor Redis is asked. So an attack from many addresses mostly waits for itself, and a customer who comes for the first time gets in.
- What is held against senders is in the memory of the program, for 10,000 of them and 10,000 networks of 48 bits at most, and only decides who goes first. The limits in Redis know nothing of the 48 bits.
- One network has 3 tries under way at most, the address of a node 10, and all browsers together that are known to one account 3.
- Whoever closes the page while they wait leaves the line, and no session is started for them.
- The body of a sign-in is 8 KB at most, and a larger one is refused before it is read.

## What the page does

`src/components/sign-in-form.tsx` in `apps/web` is the form of the sign-in screen and of the window over a page whose session has ended.

- **It comes back by itself, and never sooner than `Retry-After` said.** With 429 or 503 `too_busy` and a wait of 5 seconds or less, it waits that long and a tenth of a second more, and sends the same again, twice at most. Coming back sooner is held against the sender, see above. Meanwhile the button shows that it works. Changing a field or leaving the page ends it.
- **The time holds for the whole page**, whatever is typed meanwhile. Somebody who corrects a letter and presses again waits for the rest of it, with the button as before, and then the new text is sent. After a longer wait, such as 15 minutes, nothing is sent for the same email address until it is over: the page says how many minutes are left. Another address may be tried. A page that is loaded anew does not know of it any more and asks once. A wait is over as soon as one of two clocks says so: that of the device, which can be put right meanwhile, or the one of the browser that only goes on, which can stand still while the device sleeps. `src/session/patience.ts` decides all this.
- **One try is under way at most**, however often the button is pressed. Whoever corrects something and presses again meanwhile is not forgotten: the form keeps the last such press, with the text of that moment. It is sent when the try is refused, after the wait that the server asked for, if any. It is dropped when the try succeeds and when somebody goes on typing. Pressing again without a change sends nothing, because the answer that is on its way is the answer to that too.
- Its words go by the `code` of the answer, never by the status: 401 is a wrong password as well as an ended session.
- The email address and the password stay as typed after every refusal. After a wrong password the password has the focus and is selected.
- The password is in the form and in the body of the request, and nowhere else. When the form goes, it takes the text out of the field, because a browser can keep a field that is no longer on the page. `web-flows` looks for it everywhere else afterwards, in the memory of the page too, right after signing in with Enter.
- The window has the box for `remember` as well. It is chosen when the last sign-in on this page chose it. After the page was loaded anew nobody knows that, so a session that ends more than two hours from now counts as one with `remember`, because without it an hour is the most. The person can change it.
- Whoever goes to another page while the window is open still has it there. Once they have signed in, the keyboard is at the heading of the page that is shown. What they changed on the page before is not sent, and a message at the top says that it was not saved, also when they close the window without signing in.

## Second steps

An account with any row in `mfa_devices` whose type is not `passkey` gets `second_step_required`, once the password is right. Until second steps are built it cannot sign in.

## Sessions

Every way to sign in ends in `startSession` (`src/sessions/session.ts`), after it has made sure who this is and that no more is needed. Hand it the account as it was read for that.

- The cookie holds 256 random bits and nothing else: `__Host-session`, or `session` when `PANEL_BASE_URL` is http, where `__Host-known` is `known`. The table `session` holds the SHA-256 of them. Cookies have `Max-Age` and never `Expires`, because the clock of a local copy is not that of the browser.
- Without `remember` a session ends an hour after its last use and 24 hours after the sign-in at the latest. "Last used" is written once a minute at most, so it can end up to a minute early. With `remember` it ends some days after the sign-in.
- The session has a token, which the page sends in `X-CSRF-Token`. What changes something needs it. What reads does not, but when it comes along it has to belong to the cookie as well, or the answer is 403 `invalid_csrf_token`: then the page is that of another session, perhaps of another account. Only `/api/v1/session` is asked without it, to find out who it is.
- It also ends when the password or the email address changes, by whatever means: the row holds a keyed fingerprint of both. A new `PANEL_KEY` ends all sessions.
- The account, its rights and the settings are read for every request, so a change counts at once. A banned account can ask for its session and sign out, and gets `account_banned` everywhere else.
- Signing in ends the session that the browser had, and removes those of the account that are over. Rows of deleted accounts stay; they are of no use to anybody.

## Settings

They are rows of the table `config`, made by the migration that makes the table `session`; `database.md` says how to read them. A row that is missing means the default, and so does a number that does not fit, with a line in the log.

| Setting | Meaning | Default |
| --- | --- | --- |
| `rememberMeDuration` | How many days a session with `remember` lasts, 1 to 3650 | 7 |
| `enable_login_bind_ip` | Yes: a session ends when its address changes. The address of a node does not count | no |
| `enable_login_bind_device` | Yes: a session ends when the browser gives itself another name | yes |
| `login_log` | Yes: every try whose password was checked is written to `login_ip` | no |

## An operator in the local copy

The accounts of the made-up data have no password. This gives one to an account of the running copy:

```sh
v2/bin/panel up
v2/bin/panel run -- node v2/apps/api/dev/set-password.ts customer-17@example.com 'a password'
```

It says whether the account is an operator, is banned, or has a second step, with which it cannot sign in yet. Number 17 is an operator; number 1 is one too, but has a second step. `v2/tools/dataset/src/customers.ts` says what the others are.
