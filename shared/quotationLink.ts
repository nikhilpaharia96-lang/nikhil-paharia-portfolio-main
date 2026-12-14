/**
 * Shareable client link for a quotation. The whole quotation travels inside the URL *fragment* (the part after #), compressed with
 * deflate and base64url-encoded. Fragments are never sent to any server, so no database or API function is needed and the link
 * works until the quotation's own "valid until" date. Anyone with the link can read it — treat it like a PDF you've sent.
 */
import { normalizeQuotation, validateQuotation, type Quotation } from "./quotation.js";

export const MAX_DECODED_BYTES = 256 * 1024;

const toB64 = (u: Uint8Array) => { let s = ""; for (const b of u) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const fromB64 = (t: string) => { const b = atob(t.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(data as BufferSource).then(() => writer.close()).catch(() => undefined);
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { await reader.cancel(); throw new Error("too large"); }
    chunks.push(value);
  }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Quotation → compact URL-safe token. */
export async function encodeQuotation(q: Quotation): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(q));
  return toB64(await pipe(json, new CompressionStream("deflate-raw")));
}

/** Token → validated Quotation, or null if it is damaged, oversized or not a valid quotation. Never throws. */
export async function decodeQuotation(token: string): Promise<Quotation | null> {
  try {
    if (!token || token.length > 200_000 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
    const raw = await pipe(fromB64(token), new DecompressionStream("deflate-raw"), MAX_DECODED_BYTES);
    const q = normalizeQuotation(JSON.parse(new TextDecoder().decode(raw)));
    const sane = typeof q.number === "string" && typeof q.title === "string" && Array.isArray(q.items) && Array.isArray(q.milestones) && Array.isArray(q.modules) && Array.isArray(q.timeline) && Array.isArray(q.recurring)
      && q.items.every((i) => typeof i?.item === "string" && typeof i?.basis === "string" && typeof i?.amount === "number")
      && q.milestones.every((m) => typeof m?.label === "string" && typeof m?.percent === "number")
      && q.modules.every((m) => typeof m?.name === "string" && typeof m?.details === "string")
      && q.timeline.every((t) => typeof t?.phase === "string" && typeof t?.duration === "string")
      && q.recurring.every((i) => typeof i?.item === "string" && typeof i?.basis === "string" && typeof i?.amount === "number")
      && q.termGroups.every((g) => typeof g?.heading === "string" && Array.isArray(g?.points) && g.points.every((p) => typeof p === "string"));
    if (!sane || validateQuotation(q).length) return null;
    return q;
  } catch { return null; }
}

export const clientLink = (origin: string, token: string) => `${origin}/q#${token}`;
