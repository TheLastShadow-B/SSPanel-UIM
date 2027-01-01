# Copied components

These files come from shadcn/ui 4.24.1 (style `base-nova`, built on Base UI). Their parts, names and behaviour are the
originals'; their look is ours, from Design.md. A newer version is therefore compared for behaviour, not for classes.
Put anything of our own in `../components`.

| File | Change, besides the look, the icons and the import paths |
| --- | --- |
| all | parts and variants that Design.md has no use for are gone: lines between things, descriptions, badges of keys, buttons in outline and in red |
| `dialog.tsx`, `sheet.tsx` | the close button takes its text from `closeLabel` and is left out without one; a sheet slides in from the left only; on a phone a dialog stands at the top, above the keyboard |
| `button.tsx` | `strong` is new; `link` stays for an action inside a sentence |
| `dropdown-menu.tsx` | the item that is a link is Base UI's own, without a counterpart in shadcn/ui |
| `input.tsx` | `fieldLook` is what all fields share |
| `field.tsx` | an error has an icon |
| `spinner.tsx` | it is decoration; the words beside it say what is going on |
| `variants.css` | only the part of `shadcn/tailwind.css` that these files use |

shadcn/ui is licensed under the MIT licence, copyright (c) 2023 shadcn.
