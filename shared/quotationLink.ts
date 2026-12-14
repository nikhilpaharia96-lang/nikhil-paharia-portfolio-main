/**
 * Shareable client link for a quotation. Only what differs from the quotation's template travels in the URL *fragment*
 * (the part after #), deflate-compressed and base64url-encoded. Fragments are never sent to a server, so no database or API
 * function is needed. That keeps typical links short enough (~0.5–1.5k characters) to fit in a scannable QR code.
 * Anyone with the link can read the quotation — treat it like a PDF you've sent.
 */
import { normalizeQuotation, validateQuotation, type Quotation } from "./quotation.js";
import { fromTemplate } from "./quotationTemplates.js";

export const MAX_DECODED_BYTES = 256 * 1024;
/** Longest link we still turn into a QR code: beyond this the code gets too dense to scan comfortably from a phone. */
export const MAX_QR_URL_CHARS = 1800;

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

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ALWAYS = ["number", "date", "template"] as const;

/** Quotation → compact URL-safe token (template + differences only). */
export async function encodeQuotation(q: Quotation): Promise<string> {
  const base = fromTemplate(q.template, q.date, q.number) as unknown as Record<string, unknown>;
  const diff: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(q)) if ((ALWAYS as readonly string[]).includes(k) || !same(v, base[k])) diff[k] = v;
  const json = new TextEncoder().encode(JSON.stringify({ v: 2, t: q.template, d: diff }));
  return toB64(await pipe(json, new CompressionStream("deflate-raw")));
}

const isStr = (x: unknown) => typeof x === "string";
const isNum = (x: unknown) => typeof x === "number";

/** Token → validated Quotation, or null if it is damaged, oversized or not a valid quotation. Never throws. */
export async function decodeQuotation(token: string): Promise<Quotation | null> {
  try {
    if (!token || token.length > 200_000 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
    const raw = await pipe(fromB64(token), new DecompressionStream("deflate-raw"), MAX_DECODED_BYTES);
    const obj = JSON.parse(new TextDecoder().decode(raw)) as { v?: number; t?: string; d?: Record<string, unknown> };
    if (obj?.v !== 2 || typeof obj.d !== "object" || obj.d === null) return null;
    const num = typeof obj.d.number === "string" ? obj.d.number : "";
    const date = typeof obj.d.date === "string" ? obj.d.date : "";
    const t = obj.t as Quotation["template"];
    if (t !== "bookstore" && t !== "restaurant" && t !== "business") return null;
    const q = normalizeQuotation({ ...fromTemplate(t, date, num), ...obj.d, template: t });
    const sane = isStr(q.number) && isStr(q.title) && Array.isArray(q.items) && Array.isArray(q.milestones) && Array.isArray(q.modules) && Array.isArray(q.timeline) && Array.isArray(q.recurring) && Array.isArray(q.termGroups)
      && [q.clientName, q.clientCompany, q.clientPhone, q.clientEmail, q.subtitle, q.intro, q.commercialNote, q.timelineNote].every(isStr)
      && q.items.every((i) => isStr(i?.item) && isStr(i?.basis) && isNum(i?.amount))
      && q.recurring.every((i) => isStr(i?.item) && isStr(i?.basis) && isNum(i?.amount))
      && q.milestones.every((m) => isStr(m?.label) && isNum(m?.percent))
      && q.modules.every((m) => isStr(m?.name) && isStr(m?.details))
      && q.timeline.every((x) => isStr(x?.phase) && isStr(x?.duration))
      && q.termGroups.every((g) => isStr(g?.heading) && Array.isArray(g?.points) && g.points.every(isStr));
    if (!sane || validateQuotation(q).length) return null;
    return q;
  } catch { return null; }
}

export const clientLink = (origin: string, token: string) => `${origin}/q#${token}`;
export const fitsInQr = (url: string) => url.length <= MAX_QR_URL_CHARS;
