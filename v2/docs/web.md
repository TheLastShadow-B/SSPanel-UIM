# The web apps

`apps/web` holds two apps on one set of components. `customer` is served under `/`, `admin` under `/admin/`. They are built separately, so a customer never downloads the operator's code.

| Folder | What belongs there |
| --- | --- |
| `src/customer`, `src/admin` | one app each: its pages, its menu and all its words. Neither imports from the other |
| `src/components` | our components. They take data and words, and know nothing of a page |
| `src/ui` | components copied from shadcn/ui, kept close to the originals; its README lists what was changed |
| `src/shell` | the frame around every page, what stands in its place while nobody can use it, and what starts an app |
| `src/session` | who is signed in, and what follows from it |
| `src/api` | the client for the API |
| `src/wording` | the words both apps share |
| `server` | the function that serves a built app: `Request` in, `Response` out |
| `sample` | pages that show every component and state with made-up data. Only the checks build them |
| `tools` | what builds the apps and opens them in a browser |
| `flows` | what people do with the apps, in front of the real server; `flows/stage` is what does it |

## Adding a page

1. Write it in `src/<app>/pages/<name>.tsx`; it exports a component called `Page` and begins with `PageHeader`. A larger feature gets its own folder.
2. Add one line to `src/<app>/pages.ts`. The code of a page is loaded when somebody goes there.
3. Put its words in `src/<app>/wording/zh.ts` and read them with `useWording()`. A test refuses words anywhere else. The type of the wording comes from that file: another language is a second object of the same type, and does not compile while a text is missing.

The last part of a page's address has no dot in it: the server takes such an address for a file.

## Who is signed in

A page never asks who is signed in and never handles an ended session. `src/session/session.ts` does, and `Gate` in `src/shell/gate.tsx` shows a page only to somebody who may see it. This is for the eye; the server refuses by itself.

| What `GET /api/v1/session` says | What is seen, at the same address |
| --- | --- |
| nothing yet | nothing, and after half a second a sign that it is loading |
| nobody is signed in | the sign-in screen. Afterwards the page is simply there, so there is no "next" address. Its title takes the keyboard, because the form that had it is gone; `useArrival` does that |
| no answer, or a failure | that, and a button to try again. It is never taken for "nobody" |
| a banned account | that, the reason as plain text, and signing out |
| no operator, in the operator's app | that, and the way to the customers' app (`onlyOperators` in `src/admin/app.tsx`) |
| anybody else | the page |

- **Ask with `useApi()`.** It sends the token with every request, also with one that only reads: by it the server sees that the browser has the cookie of somebody else by now, and refuses. So no page ever shows one account the data of another. What it does about a refusal is decided by the code of the answer: `not_signed_in` opens the window that asks for the password, and `invalid_csrf_token` asks for the session again, because another tab may have made a new one. Each is done once for everything that was refused at the time. Then the request goes out once more. A page only sees the final answer.
- **While the window is open** every question of the page waits for it, so nothing is on its way. A page that says what it is doing asks `useIsSigningIn()` first, and says that the session has ended.
- **Who leaves a page** while the window is open gets nothing finished behind their back: what changes something is not sent again then, and one sentence at the top of the page that is shown says that it was not saved. The window stays, because the session has ended for every page.
- **One load of a page serves one account.** After signing out, and when another account turns up, `loadAnew` loads the page from nothing. So whatever a page or a library kept is gone, and no page has to clean up. Never go from one account to another without it.
- **Nothing of the session is stored.** The token is in memory; the cookie cannot be read by a page. Do not put anything of an account into local storage.
- **Tabs** tell each other "signed in" and "signed out" over a `BroadcastChannel`, and nothing else. Each then asks the server. When it gets no answer, it takes its page away and offers to try again, because nobody can say whose page it is. A page that the browser brings back from its memory asks too.
- **Only `askServer` in `session.ts` asks who is signed in.** An answer counts when nothing newer has happened in the tab: no later question, no sign-in, no signing out. Ask in no other way, or an old answer brings back what is gone.
- **The account** is `useAccount()`.

`SignInForm` in `src/components` is both the screen and the window, so they wait and speak alike. Its children stand above the button: the place for a captcha. A passkey, "forgot password" and "register" belong into `src/shell/sign-in-screen.tsx`, below the form; passkeys also add "webauthn" to the `autocomplete` of the first field. A new reason for a refusal gets a line in `src/components/problem-text.ts` and a sentence in the wording. Nothing that the server or a library wrote is ever shown: the words go by the code, and for a field by the code and the field. A page that knows better words for a field of its own gives them to `useSave`: `{ name: { taken: '…' } }`. `sign-in.md` says what the form does when the server asks to wait.

The types of the answers come from `packages/contract`. Write a small reader for each with `src/api/read.ts`: it does not compile when it leaves out a field of the type, and the schemas themselves would bring zod into the first page. Import from `@panel/contract` with `import type` only.

A question is asked again by itself after the time that the server names in `Retry-After`, but never sooner than after 5 seconds and never later than after 60: `waitFor` in `src/api/queries.ts`. A page that has nothing to show yet waits no longer than 30 seconds and then offers a button, unless it says otherwise. A page that decides by itself when to ask uses that too. Only the sign-in goes by the exact number ([sign-in.md](sign-in.md)).

## How things look

`Design.md` at the root of the repository decides it, and `web-design` measures it in the browser. Every value it names stands once, in `src/theme.css`: colours, sizes of type, corners, the shadow. Tailwind's own values are switched off, so a class such as `text-xs` or `bg-red-500` makes nothing. `tools/design-spec.ts` holds what the check permits; the two change together.

- **Colour.** Everything is grey but one accent, for the main action, the chosen item, links, the focus and the key figure. A page has one main action. While an item is open beside its list, saving it is the main action, and that of the list becomes `secondary`.
- **States.** `StateBadge` gives each a word, an icon and a weight. Only what is offline has a colour, red, and nothing else is red, not even an error or a delete button: the operator allowed this one exception to the single accent on 31 December 2026. What needs attention stands first.
- **Type** is Geist in 18, 16 and 14 px; 18 is a heading or the key figure and is bold. Chinese letters come from the device. The sample pages load a Chinese font of their own, because the test machine has none with a bold weight; the apps never do. The flows put the same font into a page while they take a picture of it.
- **Space** separates things, in multiples of 4 px: no lines between rows or sections, no box inside a box. A field has a fill, and an outline instead of it when something is wrong.
- **Words.** A title has no line below it and a field no hint. A second fact about a row is a column. An empty or failed part is one sentence and one action.
- **Icons** come from Reicon, one by one, and are drawn by `Icon`: `import Home from 'reicon-react/icons/Home'`, then `<Icon of={Home} />`. It sets the size, the frame and the stroke. Some drawings of Reicon are too fine for 18 px; look at the picture.
- **Shadow**: `shadow-float`, for what floats above the page and nothing else.
- **Secondary actions** have the class `reveal`, and the part of the page they belong to has `reveal-area`. They appear when the pointer is there, when the keyboard is there, and while the area has `data-busy`. A device whose pointer cannot rest on anything always shows them; only the button that shows a password waits there until something is typed. Never use `hidden` and `hover:` for this: the keyboard does not reach what is not there.
- **A menu inside a menu** is a `Submenu`. It waits before it opens and closes, and stays open while the pointer is on its way to it.

## Rules for components

- A button that does work is an `ActionButton`: it shows progress, then the result, and the reason when it fails. Use `useMessages()` only for a result that cannot be seen on the page.
- Whatever shows why something failed shows it with `ProblemMessage`. When the session has ended and somebody has closed the window, it has a button that asks again.
- A message is told to a screen reader once. That of a field is its description, and is told when the keyboard goes there; it speaks for itself only when the keyboard is in the field already. Every other one is an alert.
- A window of ours is a `Modal`. On a phone it stands at the top, above the keyboard. Nothing in it has `autoFocus`: say with `initialFocus` where the keyboard goes, and the window brings it back afterwards. When somebody can be on another page by then, `finalFocus` names the heading of that page.
- A small change that can be taken back happens at once: `useMessages().undoable`. One that cuts people off, spends money or cannot be undone asks first: `ConfirmDialog`, whose `effect` names what will happen.
- "Nothing there", "nothing matches", "loading" and "could not be loaded" are four different things. `DataTable` shows all four; elsewhere use `EmptyState`, `LoadingRows` and `FailedState`.
- A form uses `useAppForm` with `useSave`. A refusal of the server is written next to the fields it names, and nothing typed is lost.
- A list uses `DataTable` with `useListAddress`, so that its search, order and filters are in the address. Each column says with `phone` what becomes of it on a phone. The filters come up when a pointer is near, and all of them stay while one is in use. On a phone they and the order are behind one button, which counts what is in use. The menu for the order closes after a choice, and that of a filter stays open for more.
- A list chooses its columns by the room that it has (`columns-in.ts`). The first column is the name, has no `width`, and keeps at least 320 px in a table. While it has less, the columns with the lowest `givesWay` go, those with the same number together; a column without one always stays. With less than 600 px a list is no table but one line for each item, and beside an open item that line gives up its `detail` for the name. So a wider window never has shorter names than that. Only a phone has less room for a name.
- The rows that a list gets are in their usual order already. They keep their places while somebody is at the page: until one minute after the pointer moved, a finger touched or scrolled, or a key was pressed (`useSomebodyThere`). A pointer at rest, the keyboard in the list and an open item hold nothing longer than that. New values appear where the row stands. The right order comes back when the person changes the search, the order or a filter, with the first answer after they come back to the page when it comes within 5 seconds, and with the first answer that comes while nobody is there; never by itself. An answer that comes later than those 5 seconds finds somebody who may be at work again, and for them the minute counts. With `gone`, a deleted row stays until then and says so; a new one waits at the end.
- `load` tells the list with `at` when its values came, such as the time of the answer. Only another time lets the rows take another order; a new array does not. What somebody changes on the page is seen at once, where the row stands.
- `searchIn` says where the search of a list looks; without it, in the words of every column. A filter whose choices come from the rows has `accepts`, for values that an address asks for and no row has today. After "clear the filters" the keyboard is in the search. Names are put in order by `inOrder`, and by nothing else.
- An open item is a `SidePanel`, with `useOpenItem` for its address. It stands beside the list only where at least 440 px are left for the list, and covers the window everywhere else, as on a phone (`useRoomBeside`). When the window gets another width, the keyboard stays in the item. An item that is opened from the list gets the keyboard at once, also when another one was open: tell the `SidePanel` with `item` which one it is. It is on the item itself, so that its name is read out first; End, Home, the page keys, the arrows up and down and the space bar scroll its text from there, and from a button above the text, where the space bar presses. `neighbours` and `onStep` give it the buttons and the keys K and J that lead to the item before and after; the list tells them with `onNeighboursChange`. Give the list `openId`: it marks the item, scrolls to it when the page was opened with it, and brings the keyboard back when it is closed. What has to be known of everything in it, such as how old it is, goes into `notice`, which floats over its end and can be seen wherever the item is scrolled to. It has its own room after the last line, however high it is, so it hides nothing for good. An item that covers the page takes everything else from the eye and from a screen reader, so what the page says about all of it goes there as well.
- An item that has too much for one view has parts, with `useOpenPart`. The address names the part after the item, `?open=12&part=settings`, and the first one not at all. The item before and after show the same part; one that is opened from the list begins with the first. A part is no step in the history.
- What an answer changes is said to those who only hear the page with `useNews` and `NewsReader`: only what somebody has to know at once, each thing once, up to three by name and more as a number. With the first answer nothing has changed yet, so give it a text then only for what has to be known at once. Put one `NewsReader` on the page and one into the open item. The name of the next item is read out by the `SidePanel`. Closing an item says nothing.
- In the history the list is one entry and the open item the next one, however many items follow each other there and whatever is chosen in the list meanwhile. Closing the item goes back to the entry of the list, which then takes over what was chosen, so the next "back" leaves the list. It leads to the same place in the list, because `useOpenItem` writes into the history which place the item was opened from, and `scrollKeyOf` keeps the two together. Open an item in no other way.
- A moment is an `Ago`: "20 seconds ago", and the full time in the zone of the panel for whoever presses it. It counts by the clock of the panel: `src/api/server-clock.ts` takes the time from the header `Date` of each answer, a failure too, so a computer with a wrong clock shows the right age. Until an answer says the time, the clock of the computer counts. Take the time for anything that the panel dates from `serverClock`, or from `useNow` in a component. An amount of traffic is written by `amountOf`, and by nothing else. When something was is written by `whenText` and `spanText` in `src/components/time.ts`, and how long it took by `lengthText`; all three take the day and the hour from the text that the API sent, which is in the zone of the panel, and never from the browser.

## The list of nodes

`src/admin/nodes/condition.ts` decides the one thing that is said about a node. The order, the numbers above the list and the filter for the state follow from it.

- **Order:** offline, never checked in, late, out of traffic, a carrier down, a carrier slow, not measured; then all that are fine; the hidden ones last. Within each, by name, and by number when the names are the same. That a visible node which has never checked in is a problem is decided here: the API gives none for it.
- **Kinds:** each node is of one: offline, with a problem, fine, hidden, or waited for. The numbers above the list count them in this order, so together they are all nodes; that of the nodes waited for is there only while there are some. A node that is fine has the same word in its row as in the number and in the filter. Each number shows its nodes and clears the search. The filter and the address use the same kinds: `state=offline`, `problem`, `fine`, `hidden` or `awaited`.
- **Hidden** comes before everything else. Such a node is no problem and not offline, and has a dash in place of its carriers.
- **Fresh:** the status is asked for 15 seconds after the last answer has come, only while the page is seen, and at once when somebody comes back to it. A busy server gets the time it asks for. The status also says whether customers can see a node, so one that was hidden or shown again is right with the next answer. All about the nodes is read again when one is new or gone, and otherwise after 5 minutes.
- **Old:** when a question fails, everything stays, and a line at the bottom says how old it is. For a busy server it says so only after a minute. When the values are more than a minute old and the next answer takes longer than half a second, the line is there until the answer is, so nobody who comes back takes old values for new ones. Where an open node covers the list, the same line is there.
- **Awaited:** nodes cannot check in while the panel is away. After a question without an answer, and when more than half of the nodes that were online fall silent at once, a silent node is waited for instead of being called offline, when it checked in later than 3 minutes before the last good answer: it was online then. This ends after 105 seconds, and the page shows it with the next answer, 15 seconds later at most. Nothing is waited for on the first load, and that nodes fell silent at once counts only when the last answer is a minute old at most: after a longer time nobody can tell. Busy, which is a 503 with `Retry-After`, is not away.
- **Stopped together:** when at least 3 visible nodes, and more than half of the visible nodes that have ever checked in, are late or offline and checked in last within 90 seconds of each other, a sentence above the list says so, with the time of the last check-in, and that the cause may be the panel or its network (`outage.ts`). The nodes stay offline in the list. Nodes that stopped at another time are not counted in the sentence and do not hide it. It comes from the values alone, so it is there on the first load too, and goes with the answer that no longer shows it. While nodes are waited for there is only the line about the waiting. Its room above the list is always kept, so no row moves when it comes or goes. Where an open node covers the list, it is over the node.
- **Names:** two nodes with the same name have their number behind it. One whose name has nothing that can be seen is called "未命名" everywhere, with its number; `isUnseen` in `one/settings/shown.ts` says what cannot be seen.
- **Read out:** a node went offline, or is back, and that many nodes stopped together, once for each such moment; this one also with the first answer. Of the open node alone also that it was hidden or deleted, once, whichever answer says it first. Not other problems, no single node with the first answer, and not nodes that are waited for; one that stays away when the waiting is over is said then. The open node is always named (`node-news.ts`).

## One node beside the list

`src/admin/nodes/beside.tsx` is the frame: the name, the state, the parts and the sentence about old values. Each part has a folder in `src/admin/nodes/one/`.

- **To add a part:** make a folder with a component that takes `PartProps` (`one/part.ts`), give it a name in `parts` of `wording/nodes.zh.ts`, and add one line to `one/parts.ts`. `shows` names the questions whose answers the part shows: the last 24 hours are asked for only where they are named, and the sentence about old values is about these. The tab, the address, the next and the previous node, the top of the page and the keyboard come with the frame.
- **What a part gets:** `node` is what the list knows, 15 seconds old at most; take from it whatever it has. `whole` and `connectivity` are the two questions about this node alone (`one/questions.ts`), asked again after a minute. Put what hangs on one of them into an `Answer`: it shows that it is on its way, that the panel is busy, or that it could not be loaded, and leaves the rest of the part alone. `show` opens another part.
- **Nothing of another node:** each question has the number of the node in its key, and what was known of a node is forgotten when it is left. So a late answer is never shown for the next one, and nobody sees old details when they come back.
- **The last 24 hours are heavy** for the panel, so they are asked for only when somebody stays at a node for a moment, and once more when the list has another state for a carrier.
- **Old:** each place has one sentence at a time (`one/how-old.ts`). It is about the oldest of what is shown there and of which there is something to say: its last question failed, or its next answer is missed and takes long. What the open part does not show is not asked for, may be old, and has no part in it. Where the node covers the list, the list counts too. Beside the list the sentence is about the node alone. While the list says itself that it is old, it is there only for what was old already when the list had its last answer, because the list names a later time. What failed while the panel was away is asked for again with the next good answer of the list. So is what was lost on the way while the list noticed nothing, because the connection was gone only between two of its questions. Each time that is one request, and the message stays where it is until more is known. What the panel answers with a 500 waits for somebody to press, and a busy panel is asked when it said.
- **The limit** of the traffic comes from the details wherever the overview names it, as soon as they are there: the list reads it only every 5 minutes.
- **What is wrong** stands first. That it is so comes from the list, since when from the last 24 hours, or from the last check-in of a node that is silent. What began before the 24 hours has no beginning, and the page says so. After it stand the last five troubles that are over.
- **Settings:** `one/settings/shown.ts` decides what is seen of a setting; the component only draws it. To give a new one a name, add a line to `names` in `wording/node-settings.zh.ts`, at its place. The order there is the order on the page. A unit test compares the names with what the check `nodes-api` knows to be read by the panel and the nodes, so a name that is new there is missed here. Whether its value may be seen is decided by the API alone: a name here does not make it visible, and the page is told neither a secret nor how long it is.
- **The connectivity** (`one/connectivity/`, its rules in `day.ts`) draws 96 cells for each carrier. How high a cell is says how the line was, and its shade says it again: down is the highest and darkest, and what nobody knows is hardly there. None is red, because a line that is down is not a node that is offline. Below stand all troubles, in the words and the order of the overview, then the gaps, then the targets with the share of the rounds in which they answered.
- **A gap** is a time in which too little was measured, by the cells and so to a quarter of an hour. One that all carriers have is one sentence. The gap that began when the node fell silent has none, because the trouble that goes on says it already, and to the minute. A carrier that nobody measures and nobody has measured has no cells and no gap.
- **For those who do not see the cells** the cells of a carrier are one picture with one text, which names each time that is alike. Nothing in the part can be pressed, so the whole of it is one stop of the keyboard.
- Something else that is asked for again and again uses `useAskedAgain` in `src/api/ask-again.ts`, as the list does.

In a flow, `openAndStay` opens a node and waits for both answers, `factsToSee` and `troublesNow` work out from the database what the overview has to say, and `measured` gives a node its last 24 hours (`flows/stage/open-node.ts`). `measuresGroup` does so with targets of your own, and `expectDay` compares every line, cell, gap and target of the connectivity with the rounds in the database; it takes the state of a cell from how high it is drawn (`flows/stage/node-day.ts`). `expectSettings` compares the settings of an open node line by line with those that `settingsToSee` works out from the database, by a table of names of its own (`flows/stage/node-settings.ts`): change that one and the wording together.

## The security policy

`server/static.ts` sends a Content-Security-Policy that allows only the panel's own files, and no script or style written into the page. The font is one of those files; the build puts a line into the page that asks for it at once. A library that writes a `<style>` element into the page breaks it: `vite.config.ts` takes that out of Sonner, and `CSPProvider` in `src/shell/start.tsx` turns it off in Base UI. Styles set through React's `style` are allowed.

## What the checks measure

`web-build` writes the size of every file to `.out/web-build.txt` and leaves the built apps in `.out/web/`. The limit for the customers' first page counts the page, its styles, the font and every script it loads, compressed with gzip. Of its 200 KB, 183 are used; the font is 30 of them. Somebody who is not signed in loads the sign-in screen in place of a page, 194 KB in all; the flow `sign-in-home` holds it to the same limit. What the frame around every page imports is part of the first page too. `sideEffects` in `package.json` tells the build that only styles and the `main.tsx` of each app do something by being imported, so that it can leave out the rest. The account menu would add about 45 KB and the window that asks for the password about 15 KB more, so `src/shell/late.tsx` loads both after the page. The button of the menu is there at once, and a press that comes before the code is not lost. The window is loaded before it is needed: after an update of the panel its file would be gone, and with it what somebody has typed. Both together have a limit of their own, 75 KB, of which 61 are used; `web-build` prints that in a line below its result.

`web-a11y` does what `tools/steps.ts` lists, on a phone and on a computer, light and dark, and looks at the result with axe. A step that cannot be done is a failure too. Add one for every new way to use a component. Like a flow, a step does not depend on how fast the machine is. It looks at the very thing that it means, because something else on a sample page can have the same words, and what is there for a moment only is noted from before it comes, as in `sign-in-after-all`. The pictures are in `.out/screens/`. On GitHub all of it takes about four minutes. When something on the page begins to move while axe looks, such as a message that goes after 8 seconds, it looks again. A page may take 60 seconds and all of them 480; both are there for what hangs. A page that is not done by then is a failure, and the others go on. A run that is stopped after the 480 seconds says which pages it was at, the one that hangs first.

It also holds the limit to what a browser really does. It opens the first page of each app and waits until nothing more is under way, without touching anything. Every file that the page asked for by then has to be one that `web-build` counted; so a page whose content is loaded after its title cannot hide its size. What does not count stands by name in `tools/first-page.ts`, with its reason: the account menu, the window that asks for the password, the icon of the tab (10 KB at most) and the question who is signed in (4 KB at most). The code of the menu and of the window is excused only while `late.tsx` alone asks for it. As soon as the content of a page needs it too, it counts, with all that it brings along. Anything asked of another address is a failure. One thing is not noticed: a page that waits for more than about 0.7 seconds before it asks for the next file by itself.

`web-design` opens every step that has a picture and measures what the browser made of it: type, colours, spacing, corners, shadows and icons; whether anything is cut off, lies over its neighbour or runs out of its box; and whether the keyboard reaches everything a pointer does. On the pages marked `main` it also measures how much of the picture is in colour. It names the element, the property and the value. An exception is a line in `tools/design-spec.ts` with its reason; so far there is none. After `web-build`, `panel run -- node v2/apps/web/tools/design.ts v2/.out/web v2/.out/design.json <part of a name>` looks at a few steps only.

`web-flows` does what people do; see below. Its pictures are in `.out/web-flows/pictures/`.

## Flows

A flow is something that a person does, from the first page to the result: sign in with a wrong password and then the right one, or write in two tabs. `web-flows` does each on a phone and on a computer, with the built apps, the real server, a database with the made-up data, and Redis. Every feature that people use gets its flows there. Everything that can be seen on one page alone belongs into `tools/steps.ts` instead.

To add one, write `flows/<name>.flow.ts`; there is no list to edit:

```ts
export default flow({
  goal: 'Somebody types a wrong password, is told so, and then types the right one.',
  run: async ({ person, account, password, picture }) => {
    const [someone, own] = [await person(), await account()];
    someone.expect('401 POST /api/v1/session');
    const page = await someone.open('/');
    await signIn(page, { email: own.email, password: password() });
    await expect(page.getByText('邮箱或密码不正确。请重新输入。')).toBeVisible();
    await picture(page, 'wrong-password');
    await signIn(page, own);
    await expectPage(page, '首页');
  },
});
```

`flows/stage/flow.ts` describes what a flow gets, and `flows/stage/steps.ts` holds what many of them do. In short:

- `person()` is somebody with a browser and an address of their own; `open` gives them one more tab. `account()` is a new account: an operator, a banned one, one with a second step, one with a name that you give it. For other data, write to `world.database`.
- `pass(61)` lets 61 minutes pass for the server and for every browser. Timers, and what Redis forgets by itself, keep the real time. Every flow begins at the same moment, so the clock of the server goes back between two of them. What the server remembers from the flow before must not matter then: `restore` in `flows/stage/world.ts` sees to that for the name of the panel.
- `world.server.cut()` and `world.redis.cut()` take them away, `mend()` brings them back.
- Nothing may depend on how fast the machine is. What has to happen while something else is under way is held by the flow and let go by it, never timed: `hold(page, 'POST /api/v1/session')` keeps a request, `world.redis.hold()` keeps every try that waits for Redis, and `release()` lets go. Nothing that the flow counts may be under way when `hold` begins. Before the server is cut, `someone.hasFiles()` waits for what the page still loads. Before a flow says that nothing more was sent, `hearAll(page)` waits until the browser has told of everything. What a flow counts it counts at rest: `someone.hasAnswers()` ends only when every page has read the last answer and has asked for nothing more because of it. Numbers that belong together are compared as one text, because the report of a flow shows only the first lines of a difference.
- A flow waits for what it needs to see, and asks again for what may rightly come a moment later: the address of the page (`expectPath`), the keyboard in a window that has just opened (`expectSignInWindow`), the selection in the field after a refused password (`expectToTypeAnew`), a name that the server could not read in time. Nobody types as fast as a flow does, and what it types a moment too soon goes elsewhere.
- The limits of time are there for what hangs: 20 seconds for one thing, 90 for a flow, 480 for all of them. They do not say how fast something has to be. A run that is stopped after the 480 seconds says which flows it was at.
- `picture` takes the page in light and dark, as wide as the window is then. It fails when a word on it is not Chinese and is no name. `named('GB', 'ms')` says which units and names in other letters may be in the pictures from there on.
- `flows/stage/nodes.ts` makes up nodes and signs an operator in at their list. `expectAllNodes` compares the list with what it works out by itself from the rows of the database, so it knows the order and the words too: change both together. `later` moves the clocks of the panel and of the browser, and `lookAway` hides the page. The page counts the time to its next question from the last answer, so `later` waits for what is under way (`someone.hasAnswers()`) before and after; what happens in the panel in that time is given to it as `meanwhile`. How often the page has asked by now depends on how long the flow took. How long it is from an answer to the next question does not: `nodes-fresh` looks at that. Every press and every movement of the pointer keeps the rows where they are for a minute of that time.
- `listen(page)` tells what a screen reader says by itself. What lies behind an item that covers the page is not heard, and not found by `getByRole` either.
- `example: true` gives the customers' app one more page, `/example`, which reads something and has a form. It is for what every page does. Once the panel has such a page, use that one.
- Write out the words that people read instead of taking them from the wording, so that a wrong one is noticed.

Without a line in the flow for it, each of these is a failure: a line in the console, a request to another server, a violation of the security policy, an exception, an answer with a status of 400 or more, a request without an answer, a password of `password()` or `account()` in an address, the console, the storage, the history or the text of a page, another request than the sign-in, or the log of the server, and anything at all in the local storage or a database of the browser. `someone.expect('503 POST /api/v1/session', 'no answer GET /api/v1/session')` names the refusals that belong to the flow; one that never comes is a failure too. The browser itself writes a line to the console for each refusal, which no page can prevent. Only those lines are left out. `401 GET /api/v1/session` is always permitted: that is how a page hears that nobody is signed in.

```sh
v2/bin/panel check web-flows                 # all of them, a good minute
v2/bin/panel check web-flows sign-in window  # those with one of these in their name
```
