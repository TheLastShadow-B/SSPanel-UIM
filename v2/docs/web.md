# The web apps

`apps/web` holds two apps on one set of components. `customer` is served under `/`, `admin` under `/admin/`. They are built separately, so a customer never downloads the operator's code.

| Folder | What belongs there |
| --- | --- |
| `src/customer`, `src/admin` | one app each: its pages, its menu and all its words. Neither imports from the other |
| `src/components` | our components. They take data and words, and know nothing of a page |
| `src/ui` | components copied from shadcn/ui, kept close to the originals; its README lists what was changed |
| `src/shell` | the frame around every page, and what starts an app |
| `src/api` | the client for the API |
| `src/wording` | the words both apps share |
| `server` | the function that serves a built app: `Request` in, `Response` out |
| `sample` | pages that show every component and state with made-up data. Only the checks build them |
| `tools` | what builds the apps and opens them in a browser |

## Adding a page

1. Write it in `src/<app>/pages/<name>.tsx`; it exports a component called `Page` and begins with `PageHeader`. A larger feature gets its own folder.
2. Add one line to `src/<app>/pages.ts`. The code of a page is loaded when somebody goes there.
3. Put its words in `src/<app>/wording/zh.ts` and read them with `useWording()`. A test refuses words anywhere else. The type of the wording comes from that file: another language is a second object of the same type, and does not compile while a text is missing.

The last part of a page's address has no dot in it: the server takes such an address for a file.

## How things look

`Design.md` at the root of the repository decides it, and `web-design` measures it in the browser. Every value it names stands once, in `src/theme.css`: colours, sizes of type, corners, the shadow. Tailwind's own values are switched off, so a class such as `text-xs` or `bg-red-500` makes nothing. `tools/design-spec.ts` holds what the check permits; the two change together.

- **Colour.** Everything is grey but one accent, for the main action, the chosen item, links, the focus and the key figure. A page has one main action. While an item is open beside its list, saving it is the main action, and that of the list becomes `secondary`.
- **States.** `StateBadge` gives each a word, an icon and a weight. Only what is offline has a colour, red, and nothing else is red, not even an error or a delete button: the operator allowed this one exception to the single accent on 31 December 2026. What needs attention stands first.
- **Type** is Geist in 18, 16 and 14 px; 18 is a heading or the key figure and is bold. Chinese letters come from the device. The sample pages load a Chinese font of their own, because the test machine has none with a bold weight; the apps never do.
- **Space** separates things, in multiples of 4 px: no lines between rows or sections, no box inside a box. A field has a fill, and an outline instead of it when something is wrong.
- **Words.** A title has no line below it and a field no hint. A second fact about a row is a column. An empty or failed part is one sentence and one action.
- **Icons** come from Reicon, one by one, and are drawn by `Icon`: `import Home from 'reicon-react/icons/Home'`, then `<Icon of={Home} />`. It sets the size, the frame and the stroke. Some drawings of Reicon are too fine for 18 px; look at the picture.
- **Shadow**: `shadow-float`, for what floats above the page and nothing else.
- **Secondary actions** have the class `reveal`, and the part of the page they belong to has `reveal-area`. They appear when the pointer is there, when the keyboard is there, and while the area has `data-busy`. A device whose pointer cannot rest on anything always shows them. Never use `hidden` and `hover:` for this: the keyboard does not reach what is not there.
- **A menu inside a menu** is a `Submenu`. It waits before it opens and closes, and stays open while the pointer is on its way to it.

## Rules for components

- A button that does work is an `ActionButton`: it shows progress, then the result, and the reason when it fails. Use `useMessages()` only for a result that cannot be seen on the page.
- A small change that can be taken back happens at once: `useMessages().undoable`. One that cuts people off, spends money or cannot be undone asks first: `ConfirmDialog`, whose `effect` names what will happen.
- "Nothing there", "nothing matches", "loading" and "could not be loaded" are four different things. `DataTable` shows all four; elsewhere use `EmptyState`, `LoadingRows` and `FailedState`.
- A form uses `useAppForm` with `useSave`. A refusal of the server is written next to the fields it names, and nothing typed is lost.
- A list uses `DataTable` with `useListAddress`, so that its search, order and filters are in the address. Each column says with `phone` what becomes of it on a phone.
- An open item is a `SidePanel`, with `useOpenItem` for its address.

## The security policy

`server/static.ts` sends a Content-Security-Policy that allows only the panel's own files, and no script or style written into the page. The font is one of those files; the build puts a line into the page that asks for it at once. A library that writes a `<style>` element into the page breaks it: `vite.config.ts` takes that out of Sonner, and `CSPProvider` in `src/shell/start.tsx` turns it off in Base UI. Styles set through React's `style` are allowed.

## What the checks measure

`web-build` writes the size of every file to `.out/web-build.txt` and leaves the built apps in `.out/web/`. The limit for the customers' first page counts the page, its styles, the font and every script it loads, compressed with gzip. Of its 200 KB, 173 are used; the font is 30 of them. What the frame around every page imports is part of the first page too. An account menu in it adds about 45 KB, which no longer fits, and the windows and form fields of `SignInAgain` about 20 KB more. So load both with `lazy`: the menu once the page is there, the window when it is needed. The client only needs `sign-in-request.ts` from the start.

`web-a11y` does what `tools/steps.ts` lists, on a phone and on a computer, light and dark, and looks at the result with axe. A step that cannot be done is a failure too. Add one for every new way to use a component. The pictures are in `.out/screens/`.

`web-design` opens every step that has a picture and measures what the browser made of it: type, colours, spacing, corners, shadows and icons; whether anything is cut off, lies over its neighbour or runs out of its box; and whether the keyboard reaches everything a pointer does. On the pages marked `main` it also measures how much of the picture is in colour. It names the element, the property and the value. An exception is a line in `tools/design-spec.ts` with its reason; so far there is none. After `web-build`, `panel run -- node v2/apps/web/tools/design.ts v2/.out/web v2/.out/design.json <part of a name>` looks at a few steps only.
