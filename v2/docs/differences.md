# Deliberate differences

Where the new panel behaves differently from the old one on purpose. One row for each difference: what the new panel does, why, and who approved it. Describe the new behaviour only.

| New behaviour | Reason | Approved by |
| --- | --- | --- |
| Failures of the API have a real HTTP status and the format of RFC 9457, with a code, the wrong fields and a request id | Programs can tell a failure from a success, and a report can be found in the log | the plan of the rebuild |
| Every request that changes something and carries a cookie must come from the panel's own pages, and one of a signed-in caller needs the token of the login too. Not for `/mod_mu`, `/sub`, `/payment/notify` and `/callback` | Another website cannot make a browser send commands | the plan of the rebuild |
| A wrong or missing value in the configuration stops the start and is named | A mistake is seen at once, not at the first request that needs the value | the plan of the rebuild |
| The start is refused while `PANEL_KEY` or `PANEL_NODE_KEY` still has the value of the example file | Everyone knows that value | not yet approved |
| `PANEL_REDIS_TLS` encrypts the connection and always checks the server's certificate; other options of `redis_ssl_context` are not taken over | One setting with one meaning | not yet approved |
