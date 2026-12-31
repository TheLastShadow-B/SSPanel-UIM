# Deliberate differences

Where the new panel behaves differently from the old one on purpose. One row for each difference: what the new panel does, why, and who approved it. Describe the new behaviour only.

| New behaviour | Reason | Approved by |
| --- | --- | --- |
| Failures of the API have a real HTTP status and the format of RFC 9457, with a code, the wrong fields and a request id | Programs can tell a failure from a success, and a report can be found in the log | the plan of the rebuild |
| Every request that changes something and carries a cookie must come from the panel's own pages, and one of a signed-in caller needs the token of the login too. Not for `/mod_mu`, `/sub`, `/payment/notify` and `/callback` | Another website cannot make a browser send commands | the plan of the rebuild |
| A wrong or missing value in the configuration stops the start and is named | A mistake is seen at once, not at the first request that needs the value | the plan of the rebuild |
| The start is refused while `PANEL_KEY` or `PANEL_NODE_KEY` still has the value of the example file | Everyone knows that value | not yet approved |
| `PANEL_REDIS_TLS` encrypts the connection and always checks the server's certificate; other options of `redis_ssl_context` are not taken over | One setting with one meaning | not yet approved |
| The interface is a customers' app with four menu items and an operator's app with seven, light or dark as the device is set. It is black, white and grey with one blue, set in Geist, which the panel serves itself; Chinese letters come from the device. A state is told by its word, icon and weight; only what is offline is red as well. The panel's name is text, without a logo | Quiet and quick to open, and the one colour always means the same: what to do, or what is chosen | the operator's design spec, `Design.md`, and for the red the operator, 31 December 2026 |
| Pages load nothing from another server, and a strict Content-Security-Policy enforces it: no script or style written into a page runs | The panel works while other services are down or blocked, and text that somebody slipped into a page cannot run | the plan of the rebuild |
| Filters, search, order and the open item of a list are in the page's address | A list can be bookmarked or sent, and Back returns to the same place | the plan of the rebuild |
| When the session ends, the page stays as it is and asks for the password in a window on top | Nothing typed is lost | the plan of the rebuild |
| Small changes that can be taken back happen at once and offer Undo; changes that cut people off, spend money or cannot be undone ask first and name the effect | Fewer questions where nothing is at stake, a clear one where something is | the plan of the rebuild |
| `PANEL_DB_TABLE_PREFIX` must be empty; anything else stops the start | The old migrations build no database that works with a prefix, so there is none to take over | not yet approved |
| `PANEL_DB_CHARSET` must be `utf8mb4` or `utf8mb3`; anything else stops the start | Values are put into statements by the program, which is only safe in a character set it can write | not yet approved |
| Transactions run at READ COMMITTED instead of the server's usual level | After a row is locked, everything read is the newest state | not yet approved |
| The program serves the web pages itself, and an address that no page has shows the app with the words that there is no such page, with status 200. Addresses of the API, of nodes, subscriptions, payments and bots get 404 | The app decides in the browser what an address shows; programs still get a real failure | not yet approved |
| A request with a method that nobody knows gets 400 from the HTTP server, before the panel sees it, instead of 405 | The server refuses it by itself, and no node or app sends one | not yet approved |
| When the database cannot be reached, a node gets status 500 and the page for a failure | The nodes keep what they have, and whoever watches the panel sees a failure as one | not yet approved |
| An address below `/mod_mu` that no route has gets 404, whatever words it contains | Nodes have no use for the pages of the operator | not yet approved |
| The limits for nodes, the name of the panel and whether a node's address is checked are settings in the database | They can be changed while the panel runs | not yet approved |
| A node's key is counted for the limit as it was sent, markup in it included | No node sends such a key, and only somebody who has the right one can see the difference | not yet approved |
| An email address at the sign-in is compared without regard to capitals and to spaces at its ends, and otherwise exactly: é is not e | Two addresses that look alike belong to two people | not yet approved |
| Every kind of stored password can be used, whatever `PANEL_PASSWORD_METHOD` says; that key only names the kind for passwords that are stored from now on | Changing the kind locks nobody out | not yet approved |
| After 5 failures for one account from one address, 20 for one account or 50 from one address (500 when it is the address of a node) within 15 minutes, signing in is refused there with 429, also with the right password. 30 right passwords for one account in that time are the most as well. An IPv6 network of 64 bits counts as one address. Without Redis nobody signs in | Passwords cannot be guessed by trying | not yet approved |
| A browser that has signed in to an account keeps a cookie that says so for 180 days. It gives no access, but such a browser has limits of its own: 5 failures in 15 minutes | Nobody can keep an owner out by failing often enough | not yet approved |
| Few password checks run at the same time, others wait for up to about 3 seconds, and beyond that signing in is refused with 503 for a moment | Many sign-ins at once cannot stop the panel | not yet approved |
| A wrong password and an unknown account get the same answer after about the same time | Nobody learns who has an account | not yet approved |
| An account with a second step cannot sign in, and hears why once the password is right. Until second steps are built | The password alone must not be enough for it | not yet approved |
| A session is one cookie with a random number and a row in the table `session`. Without "remember" it ends an hour after its last use, and 24 hours after the sign-in at the latest | It can be ended by the server at any time, and somebody who is working is not interrupted | not yet approved |
| Signing out ends the session on the server; signing in ends the one that the browser had | A copy of the cookie is worth nothing afterwards | not yet approved |
| `enable_login_bind_ip` is off unless the operator turns it on | The address of a phone changes all the time | not yet approved |
| A session that ends because its address or its browser changed ends for good, also for whoever comes back with the old ones | Whoever tries a stolen cookie in another place makes it useless | not yet approved |
| A banned account hears `account_banned` with the reason in its session, and can do nothing but sign out. That holds for operators too | A ban counts everywhere at once | not yet approved |
