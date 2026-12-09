/**
 * Smooth scrolling is intentionally disabled site-wide (the page uses the browser's native scroll,
 * see the note above <Portfolio /> in App.tsx). Lenis and GSAP used to be bundled here even though
 * nothing ever started them, which cost roughly 100 kB of JavaScript for no visible effect.
 *
 * `getLenis()` is kept so Footer, Projects and AboutBooks keep their "use the smooth-scroll
 * instance if there is one, otherwise fall back to native scrolling" logic unchanged. It always
 * returns null now, so those components always take the native-scroll branch — exactly what
 * happened before.
 *
 * If you ever want smooth scrolling back, reinstall `lenis`, restore a controller here, and call
 * it once from App.tsx. The previous implementation is in git history.
 */

/** The small slice of the Lenis API that the components use. */
export interface ScrollController {
  scrollTo(
    target: number,
    options?: { duration?: number; easing?: (t: number) => number },
  ): void;
  stop(): void;
  start(): void;
}

/** No smooth-scroll instance exists, so callers fall back to native scrolling. */
export function getLenis(): ScrollController | null {
  return null;
}
