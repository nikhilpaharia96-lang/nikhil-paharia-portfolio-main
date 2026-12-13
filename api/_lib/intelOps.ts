import { randomBytes } from "node:crypto";
import type { Cmd, Kv } from "./intelKv.js";
import { dayOf, getVisitorRecord, K, LIMITS, toObj, contactHash, eraseVisitor } from "./intelStore.js";
import { computeEstimates, INTEREST_LABELS, INTENT_LABELS, own, projectCategory, serviceCategory, type StoredEvent } from "../../shared/intelScoring.js";
import { csvCell, LEAD_STATUSES, scoreLead, type LeadStatus } from "../../shared/intelLeads.js";
import { isVid } from "../../shared/intel.js";

/* ═════════════════ Dashboard summary (reads daily anonymous counters only — never per-visitor data) ═════════════════ */

const DAY_MS = 86_400_000;
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export const MAX_RANGE_DAYS = 92;

export function resolveRange(q: { range?: string; from?: string; to?: string }, now: number): { from: string; to: string } | { error: string } {
  const today = dayOf(now);
  switch (q.range ?? "7d") {
    case "today": return { from: today, to: today };
    case "7d": return { from: addDays(today, -6), to: today };
    case "30d": return { from: addDays(today, -29), to: today };
    case "90d": return { from: addDays(today, -89), to: today };
    case "custom": {
      if (!isDay(q.from) || !isDay(q.to)) return { error: "Choose a valid start and end date." };
      if (q.from > q.to) return { error: "The start date must be before the end date." };
      if (q.to > today) return { error: "The end date cannot be in the future." };
      const span = (Date.parse(q.to) - Date.parse(q.from)) / DAY_MS + 1;
      if (span > MAX_RANGE_DAYS) return { error: `Choose at most ${MAX_RANGE_DAYS} days.` };
      if (q.from < addDays(today, -(MAX_RANGE_DAYS + 7))) return { error: "That period is older than the data kept." };
      return { from: q.from, to: q.to };
    }
    default: return { error: "Unknown range." };
  }
}

const top = (sum: Map<string, number>, n = 10) => [...sum.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([key, count]) => ({ key, count }));

export async function getSummary(kv: Kv, range: { from: string; to: string }, now: number) {
  const days: string[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.push(d);
  const cmds: Cmd[] = [...days.map((d): Cmd => ["HGETALL", K.day(d)]), ["PFCOUNT", ...days.map((d) => K.dayUv(d))], ["ZCOUNT", K.live, now - LIMITS.LIVE_WINDOW_MS, "+inf"]];
  const out = await kv.exec(cmds);
  const hashes = days.map((_, i) => toObj(out[i]));
  const uniqueVisitors = Number(out[days.length]);
  const live = Number(out[days.length + 1]);

  const total = (f: string) => hashes.reduce((a, h) => a + Number(h[f] ?? 0), 0);
  const group = (prefix: string) => {
    const m = new Map<string, number>();
    for (const h of hashes) for (const [k, v] of Object.entries(h)) if (k.startsWith(prefix)) m.set(k.slice(prefix.length), (m.get(k.slice(prefix.length)) ?? 0) + Number(v));
    return m;
  };
  const visits = total("sessions"), enquiries = total("enq"), convSessions = total("conv"), dur = total("dur");
  const svc = group("svc:"), proj = group("proj:"), land = group("land:"), enqLand = group("enq_land:");
  const mix = new Map<string, number>();
  for (const [k, c] of svc) { const cat = serviceCategory(k); if (cat) mix.set(cat, (mix.get(cat) ?? 0) + c); }
  for (const [k, c] of proj) { const cat = projectCategory(k); if (cat) mix.set(cat, (mix.get(cat) ?? 0) + c); }
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

  return {
    range: { ...range, days: days.length },
    totals: {
      visits, uniqueVisitors, newVisitorSessions: total("new"), returningVisitorSessions: total("ret"), pageViews: total("pv"),
      avgSessionSeconds: visits ? Math.round(dur / visits) : 0, enquiries, convertedSessions: convSessions,
      conversionRatePct: pct(convSessions, visits), enquiriesPer100Visitors: uniqueVisitors ? Math.round((enquiries / uniqueVisitors) * 1000) / 10 : 0, live,
    },
    series: days.map((day, i) => ({ day, visits: Number(hashes[i].sessions ?? 0), pageViews: Number(hashes[i].pv ?? 0) })),
    services: top(svc), projects: top(proj), pages: top(group("pg:")), sources: top(group("src:")), devices: top(group("dev:")),
    countries: top(group("geo:")), regions: top(group("reg:")), cities: top(group("city:")),
    landing: top(land).map((r) => ({ page: r.key, visits: r.count, enquiries: enqLand.get(r.key) ?? 0, conversionPct: pct(enqLand.get(r.key) ?? 0, r.count) })),
    interestMix: top(mix, 11).map((r) => ({ category: r.key, label: own(INTEREST_LABELS, r.key) ?? r.key, actions: r.count })),
    notes: [
      "Counts come from visitors who opted in to analytics. Visitors who declined or use Do-Not-Track are not counted, so real traffic is higher.",
      "“Interest mix” counts service and project actions per category — it is not the per-visitor interest score.",
      "State and city counts include only visitors who also allowed approximate location.",
      "Returning = a session from a visitor who had an earlier session within the retention period.",
    ],
  };
}

/* ═════════════════ Leads + CRM ═════════════════ */

const STAGE_ORDER: Record<string, number> = { Converted: 0, Hot: 1, Warm: 2, Cold: 3 };

export async function listLeads(kv: Kv, opts: { limit: number; now: number; withContact: boolean }) {
  const [vidsR] = await kv.exec([["ZREVRANGEBYSCORE", K.idx, "+inf", "-inf", "LIMIT", 0, opts.limit]]);
  const vids = (vidsR as string[]) ?? [];
  if (!vids.length) return [];
  const cmds: Cmd[] = vids.flatMap((v): Cmd[] => [["LRANGE", K.ev(v), 0, LIMITS.EVENTS_PER_VISITOR - 1], ["HGETALL", K.prof(v)], ["HGETALL", K.crm(v)], ["HGETALL", K.obs(v)], ["LINDEX", K.consent(v), 0]]);
  const out = await kv.exec(cmds);
  const today = dayOf(opts.now);
  const rows = vids.map((vid, i) => {
    const [evR, profF, crmF, obsF, consR] = out.slice(i * 5, i * 5 + 5);
    const prof = toObj(profF), crm = toObj(crmF), obs = toObj(obsF);
    let consent: { a: boolean; p: boolean } | null = null;
    try { consent = JSON.parse(String(consR)); } catch { /* none */ }
    if (!consent || (!consent.a && !consent.p)) return null;                                   // withdrawn: not a lead
    const events: StoredEvent[] = ((evR as string[]) ?? []).flatMap((r) => { try { return [JSON.parse(r)]; } catch { return []; } });
    const status = (LEAD_STATUSES as readonly string[]).includes(crm.status) ? (crm.status as LeadStatus) : "none";
    const share = consent.p && !!prof.at;                                                       // voluntary details are only used/exported with personalization consent
    const voluntary = share ? { role: prof.role, budget: prof.budget, start: prof.start, name: prof.name, email: prof.email, whatsapp: prof.whatsapp } : null;
    const lead = scoreLead({ events, sessions: Number(obs.visits ?? 0), voluntary, status });
    const est = computeEstimates({ events, voluntary: voluntary ? { role: voluntary.role, budget: voluntary.budget, start: voluntary.start } : null, logCap: LIMITS.EVENTS_PER_VISITOR });
    return {
      vid, number: obs.n ? Number(obs.n) : null, ...lead, status, followUp: crm.follow || null, followUpDue: !!crm.follow && crm.follow <= today && status !== "converted",
      lastSeen: obs.last ? Number(obs.last) : prof.at ? Number(prof.at) : null, sessions: Number(obs.visits ?? 0),
      country: obs.ctry, region: obs.reg, city: obs.city,
      estimatedIntent: { label: est.intent.primary.label, confidence: est.intent.primary.confidence, level: est.intent.primary.level },
      ...(opts.withContact && voluntary ? { contact: { name: voluntary.name, email: voluntary.email, whatsapp: voluntary.whatsapp, role: voluntary.role, budget: voluntary.budget, start: voluntary.start } } : {}),
    };
  }).filter((r): r is NonNullable<typeof r> => r !== null && (r.score > 0 || r.status !== "none"));
  return rows.sort((a, b) => STAGE_ORDER[a.category] - STAGE_ORDER[b.category] || b.score - a.score);
}

export type CrmUpdate = { status?: unknown; notes?: unknown; followUp?: unknown };
export function validateCrm(b: CrmUpdate): { ok: true; value: { status?: LeadStatus; notes?: string; followUp?: string | null } } | { ok: false; error: string } {
  const v: { status?: LeadStatus; notes?: string; followUp?: string | null } = {};
  if (b.status !== undefined) { if (!(LEAD_STATUSES as readonly unknown[]).includes(b.status)) return { ok: false, error: "Invalid status." }; v.status = b.status as LeadStatus; }
  if (b.notes !== undefined) {
    if (typeof b.notes !== "string" || b.notes.length > 2000) return { ok: false, error: "Notes must be text up to 2000 characters." };
    // eslint-disable-next-line no-control-regex
    v.notes = b.notes.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  }
  if (b.followUp !== undefined) {
    if (b.followUp === null || b.followUp === "") v.followUp = null;
    else if (isDay(b.followUp)) v.followUp = b.followUp as string;
    else return { ok: false, error: "Follow-up must be a date (YYYY-MM-DD)." };
  }
  return Object.keys(v).length ? { ok: true, value: v } : { ok: false, error: "Nothing to update." };
}

/** CRM data is only kept while the visitor still has consent on record; a withdrawn visitor cannot be annotated. */
export async function updateCrm(kv: Kv, vid: string, upd: { status?: LeadStatus; notes?: string; followUp?: string | null }, now: number): Promise<"ok" | "not_found" | "no_consent"> {
  const [head, obsFirst, profAt] = await kv.exec([["LINDEX", K.consent(vid), 0], ["HGET", K.obs(vid), "first"], ["HGET", K.prof(vid), "at"]]);
  if (!head) return "not_found";
  let c: { a: boolean; p: boolean } | null = null;
  try { c = JSON.parse(String(head)); } catch { /* ignore */ }
  if (!c || (!c.a && !c.p)) return "no_consent";
  if (!obsFirst && !profAt) return "not_found";
  const cmds: Cmd[] = [];
  const set: (string | number)[] = ["upd", now];
  const del: string[] = [];
  if (upd.status !== undefined) set.push("status", upd.status);
  if (upd.notes !== undefined) { if (upd.notes) set.push("notes", upd.notes); else del.push("notes"); }
  if (upd.followUp !== undefined) { if (upd.followUp) set.push("follow", upd.followUp); else del.push("follow"); }
  cmds.push(["HSET", K.crm(vid), ...set]);
  if (del.length) cmds.push(["HDEL", K.crm(vid), ...del]);
  cmds.push(["EXPIRE", K.crm(vid), LIMITS.PROFILE_TTL_S]);
  await kv.exec(cmds);
  return "ok";
}

export async function exportLeadsCsv(kv: Kv, now: number): Promise<string> {
  const rows = await listLeads(kv, { limit: 100, now, withContact: true });
  const head = ["visitor", "lead_category", "lead_stage", "lead_score", "status", "follow_up", "last_seen_ist", "country", "state", "city", "estimated_intent (guess)", "estimate_confidence", "self_described_role", "self_stated_budget", "self_stated_start", "name", "email", "whatsapp"];
  const ist = (t: number | null) => (t ? new Date(t + 19_800_000).toISOString().replace("T", " ").slice(0, 16) : "");
  const lines = rows.map((r) => [r.number ? `#${r.number}` : "", r.category, r.stage, r.score, r.status, r.followUp ?? "", ist(r.lastSeen), r.country, r.region, r.city, r.estimatedIntent.label, r.estimatedIntent.confidence,
    (r as any).contact?.role, (r as any).contact?.budget, (r as any).contact?.start, (r as any).contact?.name, (r as any).contact?.email, (r as any).contact?.whatsapp].map(csvCell).join(","));
  return [head.join(","), ...lines].join("\r\n") + "\r\n";
}

/* ═════════════════ Visitor rights: access + requests (correction / deletion without the browser id) ═════════════════ */

/** Everything held about a visitor, for the visitor themself. Proof of ownership is knowing the secret 128-bit id. */
export async function accessData(kv: Kv, vid: string) {
  const r = await getVisitorRecord(kv, vid);
  if (!r) return null;
  return {
    note: "This is everything stored for this browser's anonymous visitor ID. Estimates are guesses made from your activity, not facts about you.",
    consent: r.consent,
    observed: {
      ...r.observed,
      sessionList: r.observed.sessionList.map(({ sid: _s, ...rest }) => rest),
      events: r.observed.events.map(({ s: _s, i: _i, ...rest }: Record<string, unknown>) => rest), // internal ids are not part of "your data"
    },
    provided_by_you: r.voluntary,
    estimates: r.estimates,
    internal_followup: r.crm ? { status: r.crm.status ?? "none", follow_up_date: r.crm.follow ?? null, notes: r.crm.notes ?? null } : null,
  };
}

export const DSR_KINDS = ["access", "correction", "deletion"] as const;
export type DsrKind = (typeof DSR_KINDS)[number];

export function validateDsr(b: Record<string, unknown>): { ok: true; value: { kind: DsrKind; email?: string; whatsapp?: string; message: string } } | { ok: false; error: string } {
  if (!(DSR_KINDS as readonly unknown[]).includes(b.kind)) return { ok: false, error: "Choose a request type." };
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (email && (email.length > 120 || !/^[^\s@<>]{1,64}@[^\s@<>]{1,200}\.[^\s@<>]{2,}$/.test(email))) return { ok: false, error: "Enter a valid email." };
  const wa = typeof b.whatsapp === "string" ? b.whatsapp.replace(/[\s+()-]/g, "") : "";
  if (wa && !/^\d{8,15}$/.test(wa)) return { ok: false, error: "Enter a valid WhatsApp number." };
  if (!email && !wa) return { ok: false, error: "Add an email or WhatsApp number so I can reply." };
  // eslint-disable-next-line no-control-regex
  const message = (typeof b.message === "string" ? b.message : "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g, "").trim().slice(0, 500);
  return { ok: true, value: { kind: b.kind as DsrKind, ...(email ? { email } : {}), ...(wa ? { whatsapp: wa.length === 10 ? `91${wa}` : wa } : {}), message } };
}

export async function submitDsr(kv: Kv, r: { kind: DsrKind; email?: string; whatsapp?: string; message: string }, now: number, maxOpen = 500): Promise<"ok" | "full"> {
  const [open] = await kv.exec([["ZCARD", "ai:dsr:q"]]);
  if (Number(open) >= maxOpen) return "full";
  const id = randomBytes(8).toString("hex");
  await kv.exec([
    ["HSET", `ai:dsr:${id}`, "kind", r.kind, "at", now, "status", "open", "message", r.message, ...(r.email ? ["email", r.email] : []), ...(r.whatsapp ? ["whatsapp", r.whatsapp] : [])],
    ["EXPIRE", `ai:dsr:${id}`, 400 * 86_400], ["ZADD", "ai:dsr:q", now, id], ["ZREMRANGEBYSCORE", "ai:dsr:q", "-inf", now - 400 * 86_400_000],
  ]);
  return "ok";
}

export async function listDsr(kv: Kv) {
  const [ids] = await kv.exec([["ZREVRANGE", "ai:dsr:q", 0, 99]]);
  const list = (ids as string[]) ?? [];
  if (!list.length) return [];
  const rows = (await kv.exec(list.map((id): Cmd => ["HGETALL", `ai:dsr:${id}`]))).map(toObj);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const r = rows[i];
    if (!r.kind) continue;
    // Matching visitors by the contact details the requester gave (keyed hash lookup). Needs a human to verify identity before acting.
    const hashes = [r.email ? contactHash(`email:${r.email}`) : null, r.whatsapp ? contactHash(`phone:${r.whatsapp}`) : null].filter((h): h is string => !!h);
    const found = hashes.length ? (await kv.exec(hashes.map((h): Cmd => ["SMEMBERS", K.contact(h)]))).flat() as string[] : [];
    out.push({ id: list[i], kind: r.kind, at: Number(r.at), status: r.status, message: r.message || "", email: r.email, whatsapp: r.whatsapp, matchedVisitors: [...new Set(found)] });
  }
  return out;
}

export async function resolveDsr(kv: Kv, id: string, now: number): Promise<boolean> {
  if (!/^[a-f0-9]{16}$/.test(id)) return false;
  const [kind] = await kv.exec([["HGET", `ai:dsr:${id}`, "kind"]]);
  if (!kind) return false;
  // data minimisation: once handled, drop the contact details and message; keep only that a request of this kind was closed.
  await kv.exec([["HSET", `ai:dsr:${id}`, "status", "done", "done_at", now], ["HDEL", `ai:dsr:${id}`, "email", "whatsapp", "message"]]);
  return true;
}

export { eraseVisitor, isVid, INTENT_LABELS };
