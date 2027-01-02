# Configuration

The panel is two programs: the server (`apps/api`) and the worker (`apps/worker`), which looks after the nodes and tells the operator about faults. Each reads its configuration once, when it starts, from the environment. `PANEL_CONFIG_FILE` may name a file of `KEY=value` lines to read as well; a value in the environment wins over the same key in the file. A key that is wrong or missing stops the start, with a message that names the key and never its value. An empty value counts as not given. Both can be given the same file. The rules are in `v2/packages/program/src/config/settings.ts`, and what each program makes of them is in its own `config.ts`. The worker uses `PANEL_ENV`, `PANEL_LOG_LEVEL`, `PANEL_TIME_ZONE`, `PANEL_TELEGRAM_URL` and the keys that begin with `PANEL_DB_`; it needs no other one, and no secret but the password of the database.

**Both programs need the same clock.** The worker compares times that the server has written with its own. Run them on one machine, or on machines whose clocks are kept right (NTP). When the clock of the worker is more than half a minute behind, it tells the operator that nodes do not check in, while all is well; [health.md](health.md#one-clock) says how the log shows it.

What belongs here is what the program needs before it can reach its database, and the secrets of the installation. Everything an operator changes while the panel runs is a **database setting**.

## Keys

| Key | Meaning | If not given |
| --- | --- | --- |
| `PANEL_CONFIG_FILE` | A file with more of these keys. A key in it that is not in this table stops the start | no file |
| `PANEL_ENV` | `production`, `development` or `test`. Outside production, an answer that does not match its description is an error instead of a line in the log, and `http://` addresses are allowed | `production` |
| `PANEL_LOG_LEVEL` | `fatal`, `error`, `warn`, `info`, `debug` or `trace` | `info` |
| `PANEL_HTTP_HOST` | The address the server listens on | `127.0.0.1` |
| `PANEL_HTTP_PORT` | The port it listens on; 0 takes any free one | `3000` |
| `PANEL_TRUSTED_PROXIES` | The web servers in front of the panel: addresses, or ranges such as `192.0.2.0/24`, with commas between them. Only what they write into `X-Forwarded-For` is believed. Behind such a server this has to be set, or everybody seems to have its address; [what the server must do](#a-web-server-in-front) | the other end of the connection counts |
| `PANEL_WEB_DIR` | The folder with the built web apps: the customers' in `customer/`, the operator's in `admin/`. They are read once, at the start | only the API is answered |
| `PANEL_KEY` | The secret that signatures and tokens are made with | required |
| `PANEL_BASE_URL` | The address of the panel, such as `https://example.com`: small letters, no path, no `/` at the end | required |
| `PANEL_TIME_ZONE` | The name of the time zone that days begin and end in | `Asia/Shanghai` |
| `PANEL_PASSWORD_METHOD` | The kind of hash in which new passwords are stored: `bcrypt`, `argon2i`, `argon2id`, `sha256` or `sha3`. Passwords that are stored already can be used whatever stands here | `bcrypt` |
| `PANEL_PASSWORD_SALT` | What is mixed into passwords of the kinds `sha256` and `sha3`. With another value than the one they were stored with, nobody whose password is of such a kind can sign in | nothing |
| `PANEL_NODE_API` | `true` or `false`: whether nodes are answered (`/mod_mu`) | `true` |
| `PANEL_NODE_API_URL` | The address nodes use. A request for another host is refused | `PANEL_BASE_URL` |
| `PANEL_NODE_KEY` | The key that nodes send | required, unless `PANEL_NODE_API` is `false` |
| `PANEL_SUB_URL` | The address of subscriptions. A request for another host is refused | `PANEL_BASE_URL` |
| `PANEL_DB_HOST` | The database server | required, unless there is a socket |
| `PANEL_DB_SOCKET` | The path of the database's socket. If given, the host is not used | none |
| `PANEL_DB_PORT` | The port of the database server | `3306` |
| `PANEL_DB_NAME` | The name of the database | required |
| `PANEL_DB_USER` | The database user | required |
| `PANEL_DB_PASSWORD` | The password of that user | none |
| `PANEL_DB_READ_HOSTS` | Servers that only answer questions, with commas between them. `PANEL_DB_HOST` is then the one that is written to, and a socket is not used. All have the same port, user and password | none |
| `PANEL_DB_CHARSET` | The character set of the connection: `utf8mb4` or `utf8mb3` | `utf8mb4` |
| `PANEL_DB_COLLATION` | The collation of the connection: the rule by which texts are compared and sorted | the `_unicode_ci` one of the character set, such as `utf8mb4_unicode_ci` |
| `PANEL_DB_TABLE_PREFIX` | Must stay empty: table names have no prefix | nothing |
| `PANEL_DB_CONNECT_TIMEOUT` | Seconds to wait for a connection to the database: until one is free, or a new one is open | `10` |
| `PANEL_DB_READ_TIMEOUT` | Seconds to wait for the answer to one question, from 2 to 60. The database ends a question a little earlier by itself, and waiting for a lock after half of this time; see `database.md` | `20` |
| `PANEL_REDIS_HOST` | The Redis server, or the path of its socket | `127.0.0.1` |
| `PANEL_REDIS_PORT` | The port; not used with a socket | `6379` |
| `PANEL_REDIS_DB` | The number of the Redis database | `0` |
| `PANEL_REDIS_USER` | The Redis user. Counts only together with a password | none |
| `PANEL_REDIS_PASSWORD` | The Redis password | none |
| `PANEL_REDIS_PREFIX` | What every key in Redis begins with | `panel:` |
| `PANEL_REDIS_CONNECT_TIMEOUT` | Seconds to wait for a connection, until it is ready for a command | `2` |
| `PANEL_REDIS_READ_TIMEOUT` | Seconds to wait for an answer. Then the connection is given up, and until there is another one everything that needs Redis fails at once | `8` |
| `PANEL_REDIS_TLS` | `true` or `false`: whether the connection is encrypted | `false` |
| `PANEL_REDIS_TLS_CA_FILE` | A file with the certificate of the authority that the Redis server's one is checked against. The name in the server's certificate has to be the one in `PANEL_REDIS_HOST`, too | the ones Node knows |
| `PANEL_TELEGRAM_URL` | The address of Telegram's interface for bots, or of a server of your own that passes everything on to it, where Telegram cannot be reached. Only the worker uses it. What is sent there carries the token of the bot | `https://api.telegram.org` |

### What the database and Redis say at the start

At the start the panel asks every database server once whether it can be used, and listens meanwhile.

- **The server that is written to refuses, and waiting will not help**: a wrong user or password, a database that does not exist or that the user has no right to, a collation that it does not have. The panel stops and names the key.
- **It is away, silent, or refuses only for now**, such as with too many connections: a line in the log, and the panel goes on. It uses the database as soon as it can.
- **A server of `PANEL_DB_READ_HOSTS` cannot be used**, whatever the reason: a warning in the log that says which one. The others do its work. One that was away is asked last for ten seconds, so that a silent one does not hold up every request.
- **Redis cannot be used**: a line in the log with a short code, such as `WRONGPASS`, `ECONNREFUSED` or `ERR_TLS_CERT_ALTNAME_INVALID`, and the panel goes on and tries again. That holds for a `PANEL_REDIS_DB` which the server does not have as well: nothing is ever written into another one.

`panel check connections` proves every key that begins with `PANEL_DB_` or `PANEL_REDIS_` on real servers.

### When a part of a report of traffic is set aside

A node reports once a minute how much each customer used. When one entry of such a report cannot be booked, all others are, and the log of the program has one warning for the report:

```json
{"level":40,"time":"2026-03-01T01:30:00.000Z","requestId":"…","node":7,"count":1,"notBilled":1,"entries":[{"customer":"999","u":"1000","d":"2000","reason":"customer-unknown"}],"msg":"a part of a report of traffic was set aside"}
```

`node` is the number of the node, `count` says how many entries it is about, and `notBilled` how many of them no customer is billed for. At most 20 entries are named, with the number of the customer, the bytes up (`u`) and down (`d`) as the node sent them, and a reason:

- **`customer-unknown`**: there is no such customer, or the entry names none. Nobody is billed, and the node counts the traffic. If the customer was deleted a moment ago, there is nothing to do: the node forgets them when it next asks for its customers. If it goes on, restart the program on the node, and see whether it asks this panel.
- **`amount-unreadable`**: the bytes are no number. Nobody is billed, and the node does not count them. Look after the program on the node: it sends something wrong.
- **`amount-out-of-range`**: a number of the customer would fall below 0 or become larger than the database can hold. The customer is not billed, and the numbers stay. If `u` or `d` is below 0 or absurdly large, look after the program on the node. If not, a number of the customer is at its limit: correct `u`, `d`, `transfer_today` or `transfer_total` in the table `user`.
- **`day-damaged`**: the customer **is billed**. Only the log of the hours lacks it, because the record of today cannot be read or continued, and it stays as it is. Delete the row of this customer and day in the table `hourly_usage`, and the next report begins a new one. Left alone, it is over at midnight.

With `"nodeTotal":"out-of-range"` the total of the node could not take the traffic and stayed as it was, while the customers were billed. If no entry has absurd bytes, set the used traffic of the node (`node_bandwidth` in the table `node`) back.

What is no number is not repeated, only what it was: `a text`, `a list` or `an object`. A report that is sent again because its answer was lost makes no second warning.

### A web server in front

The panel speaks HTTP and leaves TLS to a web server in front of it. That server has to do two things, because the panel decides by them who may ask:

- **Pass on the name that was asked for as `Host`**, as the caller wrote it. Nodes are answered only under the name in `PANEL_NODE_API_URL`. Many servers send the address of the panel instead when nothing is configured, and then every node gets 401 `Invalid request.`
- **Add the address of the caller at the end of `X-Forwarded-For`**, or replace the header by that address. Everybody can write this header, so the panel reads it from the end and believes only what the servers in `PANEL_TRUSTED_PROXIES` wrote. A server that passes on what the caller wrote, and adds nothing, lets everybody choose their address: they get past `check_node_ip`, and the limits for an address never fill.

For nginx on the same machine, with `PANEL_TRUSTED_PROXIES=127.0.0.1`:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

With several servers in a row each adds the address it was called from, and all of them stand in `PANEL_TRUSTED_PROXIES`. To try it, call `/mod_mu/func/ping?key=…` through the web server from a machine that is no node, while `check_node_ip` is on. The answer must be 401 `Invalid request IP.`, also with `X-Forwarded-For: 127.0.0.1` in the request. 401 `Invalid request.` means that the key or the name is wrong.

## Where each key of the old panel went

Every key of `config/.config.example.php`, in its order. A test compares this table with that file, and the one above with the code. The replay of the recordings reads it to put the new panel into the state that the old one had (`recordings.md`).

- A name such as `PANEL_KEY`: the new key. The old value keeps its meaning unless the note says otherwise.
- **database setting**: becomes a setting in the database. The task that builds the feature creates it and carries the old value over. It then writes the setting's name behind the words, as in: database setting `name`. That is the `item` of its row in the table `config`, with 1 for yes, 0 for no and JSON for a list.
- **later task**: stays part of the start configuration, and gets its key from the task that builds the feature.
- **no longer needed**: nothing takes its place, for the reason given.

The profiles of the subscriptions had a file of their own, `config/appprofile.php`. `Clash_Config`, `Clash_Group_Indexes`, `Clash_Group_Config` and the same three for Stash are now a row of the table `app_profile` for each format; see `database.md`. Whoever changed that file writes the rows when the new panel takes over.

| Old key | Where it went | Note |
| --- | --- | --- |
| `key` | `PANEL_KEY` | The value `ChangeMe` is refused |
| `pwdMethod` | `PANEL_PASSWORD_METHOD` | Only for passwords that are stored from now on: every kind that is in the database can be used |
| `salt` | `PANEL_PASSWORD_SALT` | Take it over exactly if passwords were ever stored as `sha256` or `sha3` |
| `debug` | `PANEL_ENV` | Details of an error go to the log, never into an answer; `PANEL_LOG_LEVEL` sets how much is logged |
| `appName` | database setting `app_name` | The name shown to customers, also in subscriptions and mails |
| `baseUrl` | `PANEL_BASE_URL` | A `/` at the end or a path is refused |
| `webAPI` | `PANEL_NODE_API` | |
| `webAPIUrl` | `PANEL_NODE_API_URL` | Not given: the same as `PANEL_BASE_URL` |
| `muKey` | `PANEL_NODE_KEY` | The value `ChangeMe` is refused |
| `checkNodeIp` | database setting `check_node_ip` | The interface for nodes: whether a request must come from the address of a node. The machine itself is always let in, so behind a web server this has an effect only when `PANEL_TRUSTED_PROXIES` is set and [the server adds the address of the caller](#a-web-server-in-front) |
| `db_host` | `PANEL_DB_HOST` | |
| `db_socket` | `PANEL_DB_SOCKET` | If given, the host is not used |
| `db_database` | `PANEL_DB_NAME` | |
| `db_username` | `PANEL_DB_USER` | |
| `db_password` | `PANEL_DB_PASSWORD` | |
| `db_port` | `PANEL_DB_PORT` | |
| `enable_db_rw_split` | `PANEL_DB_READ_HOSTS` | On when there is at least one server to read from |
| `read_db_hosts` | `PANEL_DB_READ_HOSTS` | A list with commas |
| `write_db_host` | `PANEL_DB_HOST` | With separate servers, put the one that is written to here |
| `db_charset` | `PANEL_DB_CHARSET` | |
| `db_collation` | `PANEL_DB_COLLATION` | |
| `db_prefix` | `PANEL_DB_TABLE_PREFIX` | Must be empty |
| `redis_host` | `PANEL_REDIS_HOST` | A path is a socket |
| `redis_port` | `PANEL_REDIS_PORT` | With a socket, leave it out instead of writing `-1` |
| `redis_db` | `PANEL_REDIS_DB` | |
| `redis_connect_timeout` | `PANEL_REDIS_CONNECT_TIMEOUT` | In seconds |
| `redis_read_timeout` | `PANEL_REDIS_READ_TIMEOUT` | In seconds |
| `redis_username` | `PANEL_REDIS_USER` | |
| `redis_password` | `PANEL_REDIS_PASSWORD` | |
| `redis_ssl` | `PANEL_REDIS_TLS` | |
| `redis_ssl_context` | `PANEL_REDIS_TLS_CA_FILE` | Of its options only the certificate file; the server's certificate is always checked |
| `enable_rate_limit` | database setting `enable_rate_limit` | Limits of requests |
| `rate_limit_sub_ip` | database setting `rate_limit_sub_ip` | Limits of requests: subscriptions, for each address, and of IPv6 for each network of 64 bits. At least 1 |
| `rate_limit_sub` | database setting `rate_limit_sub` | Limits of requests: subscriptions, for each token, however it is written. At least 1 |
| `rate_limit_webapi_ip` | database setting `rate_limit_webapi_ip` | Limits of requests: nodes, for each address. At least 1 |
| `rate_limit_webapi` | database setting `rate_limit_webapi` | Limits of requests: nodes, for the node key. At least 1 |
| `rate_limit_user_api_ip` | database setting | Limits of requests: customers, for each address |
| `rate_limit_user_api` | database setting | Limits of requests: customers, for each account |
| `rate_limit_admin_api_ip` | database setting | Limits of requests: the operator and agents, for each address |
| `rate_limit_admin_api` | database setting | Limits of requests: the operator and agents, for each of them |
| `rate_limit_node_api_ip` | no longer needed | It belongs to a second interface for nodes that is not built; nodes use `/mod_mu` |
| `rate_limit_node_api` | no longer needed | The same |
| `mail_filter` | database setting | Which mail domains may register |
| `mail_filter_list` | database setting | Which mail domains may register |
| `class_expire_reset_traffic` | database setting | Traffic, in GB, that an account is set to when its plan ends; below 0 leaves it as it is |
| `enable_kill` | database setting | Whether customers may delete their account |
| `enable_change_email` | database setting | Whether customers may change their address |
| `notify_limit_mode` | database setting | When a customer hears that little traffic is left |
| `notify_limit_value` | database setting | When a customer hears that little traffic is left |
| `Subscribe` | database setting `subscribe_enabled` | Whether subscriptions are answered |
| `subUrl` | `PANEL_SUB_URL` | Not given: the same as `PANEL_BASE_URL`. It is `https://` and the name in small letters, and the port when it is not 443. A value with capitals, with `:443`, with a path or a `/` at the end, or without `https://` has to be written anew when moving: the panel does not start with it |
| `sub_token_len` | database setting | The length of new subscription tokens |
| `auto_detect_ban_allow_admin` | database setting | Bans by the audit rules |
| `auto_detect_ban_allow_users` | database setting | Bans by the audit rules |
| `auto_detect_ban_number` | database setting | Bans by the audit rules |
| `auto_detect_ban_time` | database setting | Bans by the audit rules, in minutes |
| `detect_gfw_port` | database setting | The test whether nodes can be reached |
| `detect_gfw_url` | database setting | The test whether nodes can be reached |
| `enable_detect_offline` | database setting `telegram_operator_chat` | The Telegram chat in which the operators hear of faults of nodes: its number, such as `-1001234567890`, and not its `@name`; [health.md](health.md#who-is-told) says how to find it. It cannot be the one in `telegram_chatid`, which is the group of the customers, and that one has to be a number too, or nobody can tell. Empty, or refused for one of these reasons: nobody is told, the faults are kept all the same, and the log and the page say so. The bot is the one in `telegram_token` |
| `enable_login_bind_ip` | database setting `enable_login_bind_ip` | Whether a login ends when the address changes |
| `enable_login_bind_device` | database setting `enable_login_bind_device` | Whether a login ends when the browser changes |
| `rememberMeDuration` | database setting `rememberMeDuration` | How many days a login lasts |
| `timeZone` | `PANEL_TIME_ZONE` | The same names |
| `theme` | no longer needed | There is one interface, and it is part of the program |
| `locale` | database setting | The language of new accounts and of messages to the operator's groups |
| `jump_delay` | no longer needed | The new pages do not wait before they change to another page |
| `keep_connect` | database setting `keep_connect` | Whether an account without traffic is slowed down instead of cut off |
| `iplimit_ignore_ips` | database setting `iplimit_ignore_ips` | Addresses that do not count as a customer's device |
| `entry_shared_domain` | database setting `entry_shared_domain` | Entry groups in subscriptions: the address that nodes behind a relay have in common. Empty: no groups |
| `entry_group_domains` | database setting `entry_group_domains` | Entry groups in subscriptions: the address of each group, as JSON such as `{"1":"a.example.com","2":"b.example.com"}`. The numbers go up to 255, and a list counts from 1. A setting holds 2,048 characters |
| `jsdelivr_url` | no longer needed | The new pages bring their own files and load none from another server |
| `sentry_dsn` | later task | Reporting errors to a service outside; until then they are in the log |
| `maxmind_account_id` | later task | The task that looks up where an address is |
| `maxmind_license_key` | later task | The task that looks up where an address is |
| `geoip_locale` | database setting | The language of place names |
| `github_access_token` | later task | Downloading the customers' apps |
| `enable_r2_client_download` | database setting | Whether the customers' apps are downloaded from Cloudflare R2 |
| `r2_bucket_name` | later task | Downloading the customers' apps |
| `r2_account_id` | later task | Downloading the customers' apps |
| `r2_access_key_id` | later task | Downloading the customers' apps |
| `r2_access_key_secret` | later task | Downloading the customers' apps |
| `r2_client_download_timeout` | later task | Downloading the customers' apps |
| `tcp_concurrent` | no longer needed | Nothing in the old panel reads it; the subscription templates set it themselves |
