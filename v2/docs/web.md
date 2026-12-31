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

## Rules for components

- Colour other than grey means a state: normal, slow or down. Use `StateBadge`, which requires the word as well.
- A button that does work is an `ActionButton`: it shows progress, then the result, and the reason when it fails. Use `useMessages()` only for a result that cannot be seen on the page.
- A small change that can be taken back happens at once: `useMessages().undoable`. One that cuts people off, spends money or cannot be undone asks first: `ConfirmDialog`, whose `effect` names what will happen.
- "Nothing there", "nothing matches", "loading" and "could not be loaded" are four different things. `DataTable` shows all four; elsewhere use `EmptyState`, `LoadingRows` and `FailedState`.
- A form uses `useAppForm` with `useSave`. A refusal of the server is written next to the fields it names, and nothing typed is lost.
- A list uses `DataTable` with `useListAddress`, so that its search, order and filters are in the address. Each column says with `phone` what becomes of it on a phone.
- An open item is a `SidePanel`, with `useOpenItem` for its address.

## The security policy

`server/static.ts` sends a Content-Security-Policy that allows only the panel's own files, and no script or style written into the page. A library that writes a `<style>` element into the page breaks it: `vite.config.ts` takes that out of Sonner, and `CSPProvider` in `src/shell/start.tsx` turns it off in Base UI. Styles set through React's `style` are allowed.

## What the checks measure

`web-build` writes the size of every file to `.out/web-build.txt` and leaves the built apps in `.out/web/`. The limit for the customers' first page counts the page, its styles and every script it loads, compressed with gzip. What the frame around every page imports is part of the first page too. An account menu in it adds about 45 KB, and the windows and form fields of `SignInAgain` about 20 KB more, so load that window with `lazy` when it is needed; the client only needs `sign-in-request.ts` from the start.

`web-a11y` does what `tools/steps.ts` lists, on a phone and on a computer, light and dark, and looks at the result with axe. A step that cannot be done is a failure too. Add one for every new way to use a component. The pictures are in `.out/screens/`.
