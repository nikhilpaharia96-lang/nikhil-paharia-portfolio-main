/**
 * Tiny bridge so src/lib/analytics.ts can feed the visitor-intelligence tracker WITHOUT importing it (the tracker
 * imports analytics.ts for the shared eligibility check; this module breaks the cycle). A no-op until ./index.ts
 * registers a handler.
 */
type Handler = (name: string, tags: Record<string, string | undefined>) => void;
let handler: Handler | null = null;
export const setTapHandler = (h: Handler | null) => { handler = h; };
export function intelTap(name: string, tags: Record<string, string | undefined>): void {
  try { handler?.(name, tags); } catch { /* tracking must never break the site */ }
}
