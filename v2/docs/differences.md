# Deliberate differences

Where the new panel behaves differently from the old one on purpose. One row for each difference: what the new panel does, why, and who approved it. Describe the new behaviour only.

| New behaviour | Reason | Approved by |
| --- | --- | --- |
| The interface is a customers' app with four menu items and an operator's app with seven, light or dark as the device is set, in the device's own font. The panel's name is text, without a logo | Familiar, quick to open, and nothing to download but the app | The operator, 31 December 2026 |
| Pages load nothing from another server, and a strict Content-Security-Policy enforces it: no script or style written into a page runs | The panel works while other services are down or blocked, and text that somebody slipped into a page cannot run | The plan of the rewrite |
| Filters, search, order and the open item of a list are in the page's address | A list can be bookmarked or sent, and Back returns to the same place | The plan of the rewrite |
| When the session ends, the page stays as it is and asks for the password in a window on top | Nothing typed is lost | The plan of the rewrite |
| Small changes that can be taken back happen at once and offer Undo; changes that cut people off, spend money or cannot be undone ask first and name the effect | Fewer questions where nothing is at stake, a clear one where something is | The plan of the rewrite |
