import { useEffect, useRef } from "react";
import { toast } from "sonner";

/**
 * Quotations and documents live on the server (single source of truth for the admin, the AI and every device).
 * The browser keeps a cache so the panels still open instantly. On first open, anything that only exists in this browser is copied up once.
 */
export async function osPost(action: string, body: unknown): Promise<void> {
  const res = await fetch(`/api/admin/${action}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || "Server save failed");
}
/** Fire-and-forget: the local copy is already saved, so a failure only warns. */
export const pushToServer = (action: string, body: unknown) => { osPost(action, body).catch((e: Error) => toast.error(`Not saved to the server: ${e.message}`)); };

export function useServerList<T>(kind: "quotes" | "docs", local: T[], idOf: (x: T) => string, apply: (merged: T[]) => void): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return; done.current = true;
    (async () => {
      const res = await fetch(`/api/admin/os-${kind}`, { credentials: "same-origin" });
      if (!res.ok) return;
      const data = (await res.json()) as Record<string, unknown>;
      const remote = (Array.isArray(data[kind]) ? data[kind] : []) as (T & { state?: unknown; total?: unknown; expiresOn?: unknown })[];
      const server = remote.map((r) => { const c = { ...r }; delete c.state; delete c.total; delete c.expiresOn; return c as T; });
      const ids = new Set(server.map(idOf));
      const onlyHere = local.filter((l) => !ids.has(idOf(l)));
      if (onlyHere.length) {
        await osPost("os-import", kind === "quotes" ? { quotes: onlyHere } : { docs: onlyHere });
        toast.success(`Copied ${onlyHere.length} saved ${kind === "quotes" ? "quotation" : "document"}${onlyHere.length > 1 ? "s" : ""} from this browser to the server`);
      }
      if (server.length || onlyHere.length) apply([...server, ...onlyHere]);
    })().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
