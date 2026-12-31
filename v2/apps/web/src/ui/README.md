# Copied components

These files come from shadcn/ui 4.24.1 (style `base-nova`, built on Base UI) and stay as close to the originals as
possible, so that a newer version can be compared and merged by hand. Put anything of our own in `../components`.

What was changed, in every file: the import paths, the icons (lucide), and the layout of the code (prettier).

| File | Change |
| --- | --- |
| `dialog.tsx`, `sheet.tsx` | the close button takes its text from `closeLabel` and is left out without one |
| `field.tsx` | two lines that our lint rules refuse, with the same meaning |
| `spinner.tsx` | it is decoration; the words beside it say what is going on |
| `variants.css` | only the part of `shadcn/tailwind.css` that these files use |

shadcn/ui is licensed under the MIT licence, copyright (c) 2023 shadcn.
