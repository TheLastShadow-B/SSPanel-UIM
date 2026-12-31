/** The first stop of the keyboard on every page: past the menu, to what the page is about. */
export function SkipLink({ text }: { readonly text: string }) {
  return (
    <a
      href="#content"
      className="fixed top-2 left-2 z-50 -translate-y-16 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:translate-y-0"
    >
      {text}
    </a>
  );
}
