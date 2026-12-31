# Signing in

`POST /api/v1/session` signs in, `GET` says who is signed in, `DELETE` signs out. The routes are in `apps/api/src/features/session`, the sessions in `src/sessions`, the passwords in `src/passwords`. `panel check sign-in` proves what stands here.

## Passwords

- The text in `user.pass` decides how it is read: bcrypt, argon2i, argon2id, or 64 hexadecimal digits, which are SHA-256 or SHA3-256 with `PANEL_PASSWORD_SALT`. `PANEL_PASSWORD_METHOD` has no say in it. Nothing is written to `user.pass`.
- What PHP says of a password is right: bcrypt looks at 72 bytes and stops at a NUL, the others look at everything. `packages/cli/src/checks/sign-in/hashes.txt` holds hashes that the old panel's code made; `make-hashes.php` next to it makes new ones.
- A hash that cannot be read refuses like a wrong password, and the log names the account by its number.
- An email address is compared without regard to capitals and to spaces at its ends, and otherwise exactly. The database also takes é for e, so its answer is compared again.
- An unknown account gets the same answer as a wrong password. To take as long, it is checked against a hash as costly as that of some account.

## Limits

Failures are counted in Redis for 15 minutes: 5 for one account from one address, 20 for one account, 50 for one address. Then the answer is 429 with `Retry-After`, for the right password too, and for an account that does not exist as well. A try is counted before the password is looked at and taken back if it was no failure, so many at the same moment get no further. A success forgets the failures of that account from that address. Without Redis the answer is 503. Behind a web server `PANEL_TRUSTED_PROXIES` has to be set, or everybody shares one address and its limit.

## Second steps

An account with any row in `mfa_devices` whose type is not `passkey` gets `second_step_required`, once the password is right. Until second steps are built it cannot sign in.

## Sessions

Every way to sign in ends in `startSession` (`src/sessions/session.ts`), after it has made sure who this is and that no more is needed. Hand it the account as it was read for that.

- The cookie holds 256 random bits and nothing else: `__Host-session`, or `session` when `PANEL_BASE_URL` is http. The table `session` holds the SHA-256 of them. The cookie has `Max-Age` and never `Expires`, because the clock of a local copy is not that of the browser.
- Without `remember` a session ends an hour after its last use and 24 hours after the sign-in at the latest. "Last used" is written once a minute at most, so it can end up to a minute early. With `remember` it ends some days after the sign-in.
- It also ends when the password or the email address changes, by whatever means: the row holds a keyed fingerprint of both. A new `PANEL_KEY` ends all sessions.
- The account, its rights and the settings are read for every request, so a change counts at once. A banned account can ask for its session and sign out, and gets `account_banned` everywhere else.
- Signing in ends the session that the browser had, and removes those of the account that are over. Rows of deleted accounts stay; they are of no use to anybody.

## Settings

They are rows of the table `config`; `database.md` says how to read them. A row that is missing means the default.

| Setting | Meaning | Default |
| --- | --- | --- |
| `rememberMeDuration` | How many days a session with `remember` lasts, 1 to 3650 | 7 |
| `enable_login_bind_ip` | 1: a session ends when its address changes. The address of a node does not count | 0 |
| `enable_login_bind_device` | 1: a session ends when the browser gives itself another name | 1 |
| `login_log` | 1: every try is written to `login_ip` | 0 |

## An operator in the local copy

The accounts of the made-up data have no password. This gives one to an account of the running copy:

```sh
v2/bin/panel up
v2/bin/panel run -- node v2/apps/api/dev/set-password.ts customer1@example.com 'a password'
```

It says whether the account is an operator, is banned, or has a second step, with which it cannot sign in yet. In the data of `up` without `--data`, the account with number 1 is the operator. In that of `v2/tools/dataset`, take `customer-17@example.com`: number 1 has a second step there.
