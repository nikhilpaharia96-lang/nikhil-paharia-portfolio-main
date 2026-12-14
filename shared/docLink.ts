/**
 * Shareable client link for any Document (invoice, receipt, agreement, NDA, handover, proposal, brief, change request, AMC, policies).
 * Same idea as shared/quotationLink.ts: only what differs from a fresh document of that type travels in the URL fragment
 * (never sent to a server), deflate-compressed and base64url-encoded, so links stay short enough for a QR code.
 */
import { DOC_LABEL, newDoc, validateDoc, type Doc, type DocType } from "./documents.js";
import { MAX_DECODED_BYTES, MAX_QR_URL_CHARS } from "./quotationLink.js";

export { MAX_QR_URL_CHARS };
export const DOC_TYPES = Object.keys(DOC_LABEL) as DocType[];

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
const ALWAYS = ["type", "number", "date"];

export async function encodeDoc(d: Doc): Promise<string> {
  const base = newDoc(d.type, d.date, []) as unknown as Record<string, unknown>;
  const diff: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) if (ALWAYS.includes(k) || !same(v, base[k])) diff[k] = v;
  const json = new TextEncoder().encode(JSON.stringify({ v: 3, t: d.type, d: diff }));
  return toB64(await pipe(json, new CompressionStream("deflate-raw")));
}

const S = (x: unknown): x is string => typeof x === "string";
const N = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const STR_FIELDS = ["number", "date", "clientName", "clientCompany", "clientPhone", "clientEmail", "clientAddress", "projectTitle", "taxLabel", "paymentDetails", "notes", "upi", "mode", "reference", "towards", "startDate", "deliveryTime", "scope", "purpose", "deliveredOn", "business", "site", "email", "phone", "address"] as const;
const NUM_FIELDS = ["taxPercent", "paid", "dueDays", "amount", "totalProject", "previouslyPaid", "fee", "months", "years", "supportDays"] as const;

function shapeOk(d: Record<string, unknown>): d is Record<string, unknown> & Doc {
  if (!STR_FIELDS.every((k) => S(d[k])) || !NUM_FIELDS.every((k) => N(d[k])) || typeof d.signed !== "boolean") return false;
  if (!ISO.test(d.date as string) || !ISO.test(d.startDate as string) || !ISO.test(d.deliveredOn as string)) return false;
  const arr = (k: string) => Array.isArray(d[k]) ? (d[k] as unknown[]) : null;
  const items = arr("items"), modules = arr("modules"), ms = arr("milestones"), dl = arr("deliverables"), ho = arr("handedOver"), gr = arr("groups");
  if (!items || !modules || !ms || !dl || !ho || !gr) return false;
  const o = (x: unknown) => (typeof x === "object" && x !== null ? (x as Record<string, unknown>) : {});
  return items.every((i) => S(o(i).item) && N(o(i).amount))
    && modules.every((m) => S(o(m).name) && S(o(m).details))
    && ms.every((m) => S(o(m).label) && N(o(m).percent))
    && dl.every(S) && ho.every(S)
    && gr.every((g) => S(o(g).heading) && Array.isArray(o(g).points) && (o(g).points as unknown[]).every(S));
}

/** Token → validated Doc, or null when damaged, oversized, tampered or invalid. Never throws. */
export async function decodeDoc(token: string): Promise<Doc | null> {
  try {
    if (!token || token.length > 200_000 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
    const raw = await pipe(fromB64(token), new DecompressionStream("deflate-raw"), MAX_DECODED_BYTES);
    const obj = JSON.parse(new TextDecoder().decode(raw)) as { v?: number; t?: string; d?: Record<string, unknown> };
    if (obj?.v !== 3 || typeof obj.d !== "object" || obj.d === null || !DOC_TYPES.includes(obj.t as DocType)) return null;
    const type = obj.t as DocType;
    const date = S(obj.d.date) && ISO.test(obj.d.date) ? obj.d.date : "";
    if (!date) return null;
    const merged = { ...newDoc(type, date, []), ...obj.d, type } as Record<string, unknown>;
    if (!shapeOk(merged)) return null;
    return validateDoc(merged as Doc).length ? null : (merged as Doc);
  } catch { return null; }
}

export const docLink = (origin: string, token: string) => `${origin}/d#${token}`;
