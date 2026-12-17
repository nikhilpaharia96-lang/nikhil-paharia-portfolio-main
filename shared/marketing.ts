/** Business OS phase 4: campaigns and knowledge-base entries. Pure types + validation. */
const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";
const okDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
type R<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export const CAMPAIGN_CHANNELS = ["instagram", "facebook", "google", "youtube", "whatsapp", "email", "offline", "other"] as const;
export const CAMPAIGN_STATUSES = ["planned", "running", "paused", "done"] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export interface Campaign { id: string; createdAt: string; updatedAt: string; name: string; channel: CampaignChannel; status: CampaignStatus; start: string; end: string; spend: number; sourceTag: string; notes: string }

export function validateCampaign(i: Record<string, unknown>, create: boolean): R<Partial<Campaign>> {
  const v: Partial<Campaign> = {};
  if (create || i.name !== undefined) { const n = clean(i.name, 80); if (n.length < 2) return fail("Give the campaign a name."); v.name = n; }
  if (i.channel !== undefined || create) { const c = (i.channel ?? "other") as CampaignChannel; if (!CAMPAIGN_CHANNELS.includes(c)) return fail(`Channel must be one of: ${CAMPAIGN_CHANNELS.join(", ")}.`); v.channel = c; }
  if (i.status !== undefined) { const s = i.status as CampaignStatus; if (!CAMPAIGN_STATUSES.includes(s)) return fail(`Status must be one of: ${CAMPAIGN_STATUSES.join(", ")}.`); v.status = s; }
  for (const k of ["start", "end"] as const) if (i[k] !== undefined) { const d = clean(i[k], 10); if (d && !okDate(d)) return fail(`${k} must be YYYY-MM-DD.`); v[k] = d; }
  if (v.start && v.end && v.end < v.start) return fail("End date is before the start date.");
  if (i.spend !== undefined) { const n = Number(i.spend); if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return fail("Spend must be ₹0 or more."); v.spend = Math.round(n); }
  if (i.sourceTag !== undefined) v.sourceTag = clean(i.sourceTag, 60).toLowerCase();
  if (i.notes !== undefined) v.notes = clean(i.notes, 500);
  return { ok: true, value: v };
}

/** Attribution: a lead belongs to a campaign when its recorded `source` contains the campaign's tag (e.g. utm_campaign). No guessing. */
export const matchesCampaign = (source: string | undefined, c: Pick<Campaign, "sourceTag">) => !!c.sourceTag && (source ?? "").toLowerCase().includes(c.sourceTag);

export interface KbEntry { id: string; createdAt: string; updatedAt: string; title: string; body: string; tags: string[] }
export function validateKb(i: Record<string, unknown>, create: boolean): R<Partial<KbEntry>> {
  const v: Partial<KbEntry> = {};
  if (create || i.title !== undefined) { const t = clean(i.title, 120); if (t.length < 2) return fail("Add a title."); v.title = t; }
  if (create || i.body !== undefined) { const b = typeof i.body === "string" ? i.body.replace(/\u0000/g, "").trim().slice(0, 4000) : ""; if (b.length < 2) return fail("Write the note (at least 2 characters)."); v.body = b; }
  if (i.tags !== undefined) v.tags = (Array.isArray(i.tags) ? i.tags : String(i.tags).split(",")).map((t) => clean(t, 30).toLowerCase()).filter(Boolean).slice(0, 10);
  return { ok: true, value: v };
}
export function kbScore(e: KbEntry, terms: string[]): number {
  const t = e.title.toLowerCase(), b = e.body.toLowerCase(), g = e.tags.join(" ");
  return terms.reduce((s, w) => s + (t.includes(w) ? 3 : 0) + (g.includes(w) ? 2 : 0) + (b.includes(w) ? 1 : 0), 0);
}
