/** The first stop of the keyboard on every page: past the menu, to what the page is about. */
export function SkipLink({ text }: { readonly text: string }) {
  return (
    <a
      href="#content"
      className="fixed top-4 left-4 z-50 flex h-10 -translate-y-20 items-center rounded-md bg-foreground px-5 text-sm font-medium text-primary-foreground focus:translate-y-0"
    >
      {text}
    </a>
  );
}
