import { createHmac } from "node:crypto";
import type { Cmd, Kv } from "./intelKv.js";
import { INTEL_POLICY_VERSION, type ConsentChoice, type SafeCtx, type ValidEvent, type VoluntaryProfile } from "../../shared/intel.js";
import { classifySource, parseUserAgent } from "./visitor.js";
import { computeEstimates, type StoredEvent } from "../../shared/intelScoring.js";
import { LEAD_STATUSES, scoreLead, type LeadStatus } from "../../shared/intelLeads.js";

/**
 * REDIS SCHEMA (all keys prefixed `ai:`; every key has a TTL)
 *
 * Per visitor (vid = 128-bit random id made in the browser; pseudonymous, never derived from device traits):
 *   ai:v:{vid}:obs      HASH  OBSERVED  first,last,n(display #),visits,ctry,reg*,city*,lang,tz,scr,dev,os,br,fl,fs,fu_*   TTL 90d from last activity
 *                             (* only while the visitor's "location" consent is on)
 *   ai:v:{vid}:ev       LIST  OBSERVED  newest-first JSON events {i,t,s,n,p,k?,v?}, capped at 300                          TTL 90d
 *   ai:v:{vid}:sess     ZSET  OBSERVED  sid scored by start time                                                          TTL 90d
 *   ai:v:{vid}:prof     HASH  VOLUNTARY role,services,build,budget,start,name,email,whatsapp,at,eh,ph                       TTL 365d
 *   ai:v:{vid}:consent  LIST  CONSENT   newest-first JSON {t,a,p,l,ver,src}, capped at 20 (proof of consent)               TTL 400d
 *   ai:v:{vid}:crm      HASH  ADMIN     lead status / notes / follow-up (written in Stage 6)                               TTL 365d
 *   (ESTIMATES — interest, intent, lead score — are never stored as facts: they are derived on read from the event log by
 *    shared/intelScoring.ts, so every conclusion traces back to the events and rules behind it.)
 *
 * Per session:
 *   ai:s:{sid}          HASH  vid,start,last,act(active seconds),ev,pages,land,src,utm_*,pg(current/exit page)            TTL 90d
 *   ai:s:{sid}:seen     SET   event ids already stored (duplicate prevention)                                             TTL 2d
 *
 * Indexes / aggregates (contain no personal data):
 *   ai:live             ZSET  sid scored by last activity (live monitor; entries older than 5 min are ignored, 1 h pruned)
 *   ai:idx:visitors     ZSET  vid scored by last activity (admin list; capped at 20 000)
 *   ai:cx:{hmac}        SET   vids that gave this email / phone (HMAC only — enables access/deletion lookups)             TTL 365d
 *   ai:d:{YYYY-MM-DD}   HASH  anonymous daily counters (IST day): pv,sessions,new,ret,dur,enq,src:*,dev:*,geo:*,pg:*,land:*,svc:*,proj:*,ev:*   TTL 100d
 *   ai:d:{day}:uv       HLL   unique visitors per day (cardinality only)                                                  TTL 100d
 *   ai:seq              STR   counter for the admin-facing "Visitor #n"
 *   ai:erasures         ZSET  receipts of erasure: HMAC(vid) scored by time (no data, no vid)                             pruned at 400d
 *   ai:cap:*            STR   abuse counters (new visitors/day, events/day, per-visitor events/day)                       TTL <= 2d
 */

export const LIMITS = {
  OBS_TTL_S: 90 * 86_400,
  PROFILE_TTL_S: 365 * 86_400,
  CONSENT_TTL_S: 400 * 86_400,
  DAY_TTL_S: 100 * 86_400,
  SEEN_TTL_S: 2 * 86_400,
  EVENTS_PER_VISITOR: 300,
  EVENTS_PER_SESSION: 400,
  EVENTS_PER_VISITOR_PER_DAY: 600,
  SESSIONS_PER_VISITOR_PER_DAY: 20,
  SESSIONS_LISTED: 50,
  CONSENT_HISTORY: 20,
  LIVE_WINDOW_MS: 5 * 60_000,
  LIVE_PRUNE_MS: 60 * 60_000,
  ACTIVE_GAP_CAP_S: 300,
  VISITOR_INDEX_MAX: 20_000,
  ERASURE_RECEIPT_MS: 400 * 86_400_000,
  DEFAULT_NEW_VISITORS_PER_DAY: 3000,
  DEFAULT_EVENTS_PER_DAY: 50_000,
} as const;

export const K = {
  obs: (v: string) => `ai:v:${v}:obs`,
  ev: (v: string) => `ai:v:${v}:ev`,
  sess: (v: string) => `ai:v:${v}:sess`,
  prof: (v: string) => `ai:v:${v}:prof`,
  consent: (v: string) => `ai:v:${v}:consent`,
  crm: (v: string) => `ai:v:${v}:crm`,
  session: (s: string) => `ai:s:${s}`,
  seen: (s: string) => `ai:s:${s}:seen`,
  contact: (h: string) => `ai:cx:${h}`,
  day: (d: string) => `ai:d:${d}`,
  dayUv: (d: string) => `ai:d:${d}:uv`,
  live: "ai:live",
  idx: "ai:idx:visitors",
  seq: "ai:seq",
  erasures: "ai:erasures",
  capNew: (d: string) => `ai:cap:new:${d}`,
  capEvAll: (d: string) => `ai:cap:evall:${d}`,
  capEv: (d: string, v: string) => `ai:cap:ev:${d}:${v}`,
} as const;

/* ───────────────────────── helpers ───────────────────────── */

const IST_MS = 19_800_000;
export const dayOf = (now: number) => new Date(now + IST_MS).toISOString().slice(0, 10);

export function toObj(flat: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(flat)) return out;
  for (let i = 0; i + 1 < flat.length; i += 2) out[String(flat[i])] = String(flat[i + 1]);
  return out;
}

export interface ConsentRecord { t: number; a: boolean; p: boolean; l: boolean; ver: string; src: string }

function parseConsent(raw: unknown): ConsentRecord | null {
  if (typeof raw !== "string") return null;
  try {
    const r = JSON.parse(raw) as ConsentRecord;
    return typeof r?.a === "boolean" && typeof r.p === "boolean" && typeof r.l === "boolean" ? r : null;
  } catch {
    return null;
  }
}

/** Stable keyed hash for contact lookups. Returns null when no secret is configured (lookups then stay disabled). */
export function contactHash(value: string): string | null {
  const secret = process.env.INTEL_HASH_SECRET || process.env.VISITOR_HASH_SALT;
  if (!secret) return null;
  return createHmac("sha256", secret).update(value).digest("hex").slice(0, 40);
}

const cleanGeo = (v: string | undefined, max = 60): string | undefined => {
  if (!v) return undefined;
  let s = v;
  try { s = decodeURIComponent(v); } catch { /* keep raw */ }
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, max);
  return s || undefined;
};

/* ───────────────────────── visitor lifecycle ───────────────────────── */

async function ensureObs(kv: Kv, vid: string, now: number): Promise<void> {
  const [first] = await kv.exec([["HGET", K.obs(vid), "first"]]);
  if (first) return;
  const [n] = await kv.exec([["INCR", K.seq]]);
  await kv.exec([["HSET", K.obs(vid), "first", now, "n", Number(n), "visits", 0], ["EXPIRE", K.obs(vid), LIMITS.OBS_TTL_S]]);
}

async function purgeAnalytics(kv: Kv, vid: string, now: number): Promise<void> {
  const [sids] = await kv.exec([["ZRANGE", K.sess(vid), 0, -1]]);
  const cmds: Cmd[] = [];
  for (const sid of (sids as string[]) ?? []) cmds.push(["DEL", K.session(sid), K.seen(sid)], ["ZREM", K.live, sid]);
  cmds.push(["DEL", K.obs(vid), K.ev(vid), K.sess(vid), K.capEv(dayOf(now), vid), K.capEv(dayOf(now - 86_400_000), vid)]);
  await kv.exec(cmds);
}

async function removeContactIndex(kv: Kv, vid: string, hashes: (string | null | undefined)[]): Promise<void> {
  const cmds: Cmd[] = hashes.filter((h): h is string => Boolean(h)).map((h) => ["SREM", K.contact(h), vid]);
  if (cmds.length) await kv.exec(cmds);
}

async function purgeProfile(kv: Kv, vid: string): Promise<void> {
  const [eh, ph] = (await kv.exec([["HMGET", K.prof(vid), "eh", "ph"]]))[0] as (string | null)[];
  await removeContactIndex(kv, vid, [eh, ph]);
  await kv.exec([["DEL", K.prof(vid)]]);
}

export type ConsentResult =
  | { status: "ok" | "unchanged"; consent: ConsentRecord }
  | { status: "noop" }
  | { status: "capacity" };

/**
 * Record a consent decision (append-only history) and enforce withdrawals immediately.
 *  - analytics   → behavioural data (sessions, events, device info, country). Withdrawing DELETES it.
 *  - location    → state + city (IP-based, approximate). Only meaningful with analytics. Withdrawing deletes them.
 *  - personalization → storing the voluntary profile. Withdrawing DELETES the profile and contact index.
 *  Withdrawing analytics or personalization also deletes admin CRM data about the visitor.
 * The consent record is written FIRST so collection stops before the purge finishes.
 */
export async function recordConsent(
  kv: Kv,
  a: ConsentChoice & { vid: string; now: number; maxNewPerDay?: number },
): Promise<ConsentResult> {
  const { vid, now } = a;
  const analytics = a.analytics;
  const location = a.analytics && a.location; // location is a refinement of analytics
  const personalization = a.personalization;

  const [head] = await kv.exec([["LINDEX", K.consent(vid), 0]]);
  const prev = parseConsent(head);
  if (!prev && !analytics && !personalization) return { status: "noop" }; // a "no" from someone we never recorded stores nothing

  if (!prev) {
    const [n] = await kv.exec([["INCR", K.capNew(dayOf(now))], ["EXPIRE", K.capNew(dayOf(now)), 2 * 86_400]]);
    if (Number(n) > (a.maxNewPerDay ?? LIMITS.DEFAULT_NEW_VISITORS_PER_DAY)) return { status: "capacity" };
  }
  if (prev && prev.a === analytics && prev.p === personalization && prev.l === location) return { status: "unchanged", consent: prev };

  const rec: ConsentRecord = { t: now, a: analytics, p: personalization, l: location, ver: INTEL_POLICY_VERSION, src: a.src };
  await kv.exec([
    ["LPUSH", K.consent(vid), JSON.stringify(rec)],
    ["LTRIM", K.consent(vid), 0, LIMITS.CONSENT_HISTORY - 1],
    ["EXPIRE", K.consent(vid), LIMITS.CONSENT_TTL_S],
  ]);

  const wasA = prev?.a ?? false, wasP = prev?.p ?? false, wasL = prev?.l ?? false;
  if (wasA && !analytics) await purgeAnalytics(kv, vid, now);
  if (wasP && !personalization) await purgeProfile(kv, vid);
  if ((wasA && !analytics) || (wasP && !personalization)) await kv.exec([["DEL", K.crm(vid)]]);
  if (wasL && !location && analytics) await kv.exec([["HDEL", K.obs(vid), "reg", "city"]]);
  if (analytics && !wasA) await ensureObs(kv, vid, now);
  if (!analytics && !personalization) await kv.exec([["ZREM", K.idx, vid]]);
  return { status: "ok", consent: rec };
}

/** Permanent erasure of everything about a visitor, including consent history. Leaves only an unlinkable receipt. */
export async function eraseVisitor(kv: Kv, vid: string, now: number): Promise<{ erased: boolean }> {
  await purgeAnalytics(kv, vid, now);
  await purgeProfile(kv, vid);
  const receipt = contactHash(`erasure:${vid}`);
  const cmds: Cmd[] = [["DEL", K.crm(vid), K.consent(vid)], ["ZREM", K.idx, vid], ["ZREMRANGEBYSCORE", K.erasures, "-inf", now - LIMITS.ERASURE_RECEIPT_MS]];
  if (receipt) cmds.push(["ZADD", K.erasures, now, receipt]);
  await kv.exec(cmds);
  return { erased: true };
}

/* ───────────────────────── ingestion ───────────────────────── */

export type CollectResult =
  | { status: "ok"; accepted: number; duplicates: number }
  | { status: "consent_required" | "rejected" | "limited" };

export interface CollectArgs {
  vid: string;
  sid: string;
  ctx: SafeCtx;
  events: ValidEvent[];
  ua: string;
  geo: { country?: string; region?: string; city?: string };
  ownHosts: string[];
  now: number;
  maxEventsPerDay?: number;
}

export async function collect(kv: Kv, a: CollectArgs): Promise<CollectResult> {
  const { vid, sid, ctx, events, now } = a;
  const day = dayOf(now);
  const real = events.filter((e) => e.n !== "heartbeat");

  // P1 — reads only: consent, session ownership, visitor history, recent session count.
  const [head, sessFlat, obsFirst, recentSessions] = await kv.exec([
    ["LINDEX", K.consent(vid), 0],
    ["HGETALL", K.session(sid)],
    ["HMGET", K.obs(vid), "first", "visits"],
    ["ZCOUNT", K.sess(vid), now - 86_400_000, "+inf"],
  ]);
  const consent = parseConsent(head);
  if (!consent || !consent.a) return { status: "consent_required" }; // server-side enforcement, whatever the browser claims
  const s = toObj(sessFlat);
  const isNew = !s.vid;
  if (!isNew && s.vid !== vid) return { status: "rejected" };      // cannot write into someone else's session
  if (isNew && Number(recentSessions) >= LIMITS.SESSIONS_PER_VISITOR_PER_DAY) return { status: "limited" };
  const [firstSeen, visitsRaw] = obsFirst as (string | null)[];
  if (!firstSeen) await ensureObs(kv, vid, now);
  const returning = Number(visitsRaw ?? 0) > 0;

  // P2 — abuse counters + duplicate detection (SADD returns 1 only for ids never seen in this session).
  let fresh: ValidEvent[] = [];
  let duplicates = 0;
  if (real.length) {
    const p2: Cmd[] = [
      ["INCRBY", K.capEv(day, vid), real.length], ["EXPIRE", K.capEv(day, vid), 2 * 86_400],
      ["INCRBY", K.capEvAll(day), real.length], ["EXPIRE", K.capEvAll(day), 2 * 86_400],
      ...real.map((e): Cmd => ["SADD", K.seen(sid), e.id]),
      ["EXPIRE", K.seen(sid), LIMITS.SEEN_TTL_S],
    ];
    const r2 = await kv.exec(p2);
    if (Number(r2[0]) > LIMITS.EVENTS_PER_VISITOR_PER_DAY) return { status: "limited" };
    if (Number(r2[2]) > (a.maxEventsPerDay ?? LIMITS.DEFAULT_EVENTS_PER_DAY)) return { status: "limited" };
    fresh = real.filter((_, i) => Number(r2[4 + i]) === 1);
    duplicates = real.length - fresh.length;
    if (Number(s.ev ?? 0) + fresh.length > LIMITS.EVENTS_PER_SESSION) return { status: "limited" };
  }

  // P3 — writes.
  const w: Cmd[] = [];
  const sk = K.session(sid);
  const dk = K.day(day);
  const ua = parseUserAgent(a.ua, ctx.tp ?? 0);
  const lastPath = [...events].reverse().find((e) => e.p)?.p;
  const gap = isNew ? 0 : Math.min(LIMITS.ACTIVE_GAP_CAP_S, Math.max(0, Math.floor((now - (Number(s.last) || now)) / 1000)));

  const obs: (string | number)[] = ["last", now, "dev", ua.device, "os", ua.os, "br", ua.browser];
  if (ctx.lang) obs.push("lang", ctx.lang);
  if (ctx.tz) obs.push("tz", ctx.tz);
  if (ctx.scr) obs.push("scr", ctx.scr);
  if (a.geo.country && /^[A-Za-z]{2}$/.test(a.geo.country)) obs.push("ctry", a.geo.country.toUpperCase());
  if (consent.l) {
    const reg = cleanGeo(a.geo.region), city = cleanGeo(a.geo.city);
    if (reg) obs.push("reg", reg);
    if (city) obs.push("city", city);
  }

  if (isNew) {
    const utm = ctx.utm ?? {};
    const source = classifySource(ctx.ref, utm.source, a.ownHosts);
    const landing = (events.find((e) => e.n === "page_view") ?? events[0]).p;
    const sh: (string | number)[] = ["vid", vid, "start", now, "last", now, "act", 0, "ev", 0, "pages", 0, "land", landing, "src", source];
    for (const [k, v] of Object.entries(utm)) sh.push(`utm_${k}`, v);
    w.push(["HSET", sk, ...sh], ["ZADD", K.sess(vid), now, sid], ["HINCRBY", K.obs(vid), "visits", 1]);
    if (!returning) {
      obs.push("fl", landing, "fs", source);
      for (const [k, v] of Object.entries(utm)) obs.push(`fu_${k}`, v);
    }
    w.push(["HINCRBY", dk, "sessions", 1], ["HINCRBY", dk, returning ? "ret" : "new", 1], ["HINCRBY", dk, `src:${source}`, 1],
      ["HINCRBY", dk, `dev:${ua.device}`, 1], ["HINCRBY", dk, `land:${landing}`, 1]);
    if (a.geo.country && /^[A-Za-z]{2}$/.test(a.geo.country)) w.push(["HINCRBY", dk, `geo:${a.geo.country.toUpperCase()}`, 1]);
    if (consent.l) {  // state / city counters only for visitors who opted in to approximate location (values come from Vercel's geo headers, not the browser)
      const reg = cleanGeo(a.geo.region, 20), city = cleanGeo(a.geo.city, 40);
      if (reg && a.geo.country) w.push(["HINCRBY", dk, `reg:${a.geo.country.toUpperCase()}-${reg}`, 1]);
      if (city) w.push(["HINCRBY", dk, `city:${city}`, 1]);
    }
    w.push(["ZREMRANGEBYSCORE", K.idx, "-inf", now - LIMITS.OBS_TTL_S * 1000], ["ZREMRANGEBYRANK", K.idx, 0, -(LIMITS.VISITOR_INDEX_MAX + 1)]);
  }
  w.push(["HSET", K.obs(vid), ...obs]);
  if (!consent.l) w.push(["HDEL", K.obs(vid), "reg", "city"]);

  if (fresh.length) {
    w.push(["LPUSH", K.ev(vid), ...fresh.map((e) => JSON.stringify({ i: e.id, t: now, s: sid, n: e.n, p: e.p, ...(e.k ? { k: e.k } : {}), ...(e.v !== undefined ? { v: e.v } : {}) }))],
      ["LTRIM", K.ev(vid), 0, LIMITS.EVENTS_PER_VISITOR - 1]);
    const pageViews = fresh.filter((e) => e.n === "page_view").length;
    w.push(["HINCRBY", sk, "ev", fresh.length]);
    if (pageViews) w.push(["HINCRBY", sk, "pages", pageViews], ["HINCRBY", dk, "pv", pageViews]);
    const land = s.land ?? (events.find((e) => e.n === "page_view") ?? events[0]).p;
    let converted = !!s.enq;
    for (const e of fresh) {
      w.push(["HINCRBY", dk, `ev:${e.n}`, 1]);
      if (e.n === "page_view") w.push(["HINCRBY", dk, `pg:${e.p}`, 1]);
      if (e.n === "service_view" && e.k) w.push(["HINCRBY", dk, `svc:${e.k}`, 1]);
      if ((e.n === "project_view" || e.n === "project_open") && e.k) w.push(["HINCRBY", dk, `proj:${e.k}`, 1]);
      if (e.n === "enquiry_submit") {
        w.push(["HINCRBY", dk, "enq", 1]);
        if (!converted) { converted = true; w.push(["HINCRBY", dk, "conv", 1], ["HINCRBY", dk, `enq_land:${land}`, 1], ["HSET", sk, "enq", 1]); } // conversion = first enquiry in a session
      }
    }
  }
  w.push(["HSET", sk, "last", now, ...(lastPath ? ["pg", lastPath] : [])], ["HINCRBY", sk, "act", gap]);
  w.push(["ZADD", K.live, now, sid], ["ZREMRANGEBYSCORE", K.live, "-inf", now - LIMITS.LIVE_PRUNE_MS], ["ZADD", K.idx, now, vid]);
  w.push(["PFADD", K.dayUv(day), vid], ["HINCRBY", dk, "dur", gap]);
  for (const key of [K.obs(vid), K.ev(vid), K.sess(vid), sk]) w.push(["EXPIRE", key, LIMITS.OBS_TTL_S]);
  w.push(["EXPIRE", dk, LIMITS.DAY_TTL_S], ["EXPIRE", K.dayUv(day), LIMITS.DAY_TTL_S]);
  await kv.exec(w);
  return { status: "ok", accepted: fresh.length, duplicates };
}

/* ───────────────────────── voluntary profile ───────────────────────── */

export type ProfileResult = { status: "ok" | "cleared" } | { status: "consent_required" };

export async function saveProfile(kv: Kv, vid: string, profile: VoluntaryProfile, now: number): Promise<ProfileResult> {
  const [head, hashes] = await kv.exec([["LINDEX", K.consent(vid), 0], ["HMGET", K.prof(vid), "eh", "ph"]]);
  const consent = parseConsent(head);
  if (!consent?.p) return { status: "consent_required" };
  const [oldEh, oldPh] = hashes as (string | null)[];

  if (!Object.keys(profile).length) {
    await purgeProfile(kv, vid);
    await kv.exec([["DEL", K.crm(vid)]]);
    return { status: "cleared" };
  }
  const eh = profile.email ? contactHash(`email:${profile.email}`) : null;
  const ph = profile.whatsapp ? contactHash(`phone:${profile.whatsapp}`) : null;

  const fields: (string | number)[] = ["at", now];
  for (const [k, v] of Object.entries(profile)) fields.push(k, Array.isArray(v) ? v.join(",") : String(v));
  if (eh) fields.push("eh", eh);
  if (ph) fields.push("ph", ph);

  const cmds: Cmd[] = [["DEL", K.prof(vid)], ["HSET", K.prof(vid), ...fields], ["EXPIRE", K.prof(vid), LIMITS.PROFILE_TTL_S], ["ZADD", K.idx, now, vid]];
  if (oldEh && oldEh !== eh) cmds.push(["SREM", K.contact(oldEh), vid]);
  if (oldPh && oldPh !== ph) cmds.push(["SREM", K.contact(oldPh), vid]);
  for (const h of [eh, ph]) if (h) cmds.push(["SADD", K.contact(h), vid], ["EXPIRE", K.contact(h), LIMITS.PROFILE_TTL_S]);
  await kv.exec(cmds);
  return { status: "ok" };
}

/* ───────────────────────── admin reads (callers MUST be behind isAuthed) ───────────────────────── */

const num = (v: string | undefined) => (v === undefined ? undefined : Number(v));

export function shapeObserved(o: Record<string, string>) {
  if (!o.first) return null;
  const firstUtm: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) if (k.startsWith("fu_")) firstUtm[k.slice(3)] = v;
  return {
    firstSeen: num(o.first), lastSeen: num(o.last), sessions: num(o.visits) ?? 0, returning: (num(o.visits) ?? 0) > 1,
    device: o.dev, os: o.os, browser: o.br, screen: o.scr, language: o.lang, timezone: o.tz,
    country: o.ctry, region: o.reg, city: o.city, firstLanding: o.fl, firstSource: o.fs, firstUtm,
  };
}

function shapeSession(sid: string, s: Record<string, string>) {
  const utm: Record<string, string> = {};
  for (const [k, v] of Object.entries(s)) if (k.startsWith("utm_")) utm[k.slice(4)] = v;
  return { sid, start: num(s.start), last: num(s.last), activeSeconds: num(s.act) ?? 0, events: num(s.ev) ?? 0, pageViews: num(s.pages) ?? 0, landing: s.land, source: s.src, exitPage: s.pg, utm };
}

export async function getVisitorRecord(kv: Kv, vid: string) {
  const [obsF, profF, evR, sidsR, consR, crmF] = await kv.exec([
    ["HGETALL", K.obs(vid)], ["HGETALL", K.prof(vid)], ["LRANGE", K.ev(vid), 0, LIMITS.EVENTS_PER_VISITOR - 1],
    ["ZREVRANGE", K.sess(vid), 0, LIMITS.SESSIONS_LISTED - 1], ["LRANGE", K.consent(vid), 0, LIMITS.CONSENT_HISTORY - 1], ["HGETALL", K.crm(vid)],
  ]);
  const obs = toObj(obsF), prof = toObj(profF), crm = toObj(crmF);
  const consent = ((consR as string[]) ?? []).map(parseConsent).filter((c): c is ConsentRecord => c !== null);
  if (!obs.first && !prof.at && !consent.length) return null;
  const sids = (sidsR as string[]) ?? [];
  const sessRows = sids.length ? await kv.exec(sids.map((sid): Cmd => ["HGETALL", K.session(sid)])) : [];
  const events = ((evR as string[]) ?? []).flatMap((r) => { try { return [JSON.parse(r)]; } catch { return []; } });
  const { eh: _eh, ph: _ph, at, services, ...voluntaryRest } = prof;
  return {
    vid,
    number: num(obs.n) ?? null,
    consent: { current: consent[0] ?? null, history: consent },
    // Three deliberately separate sections — see DATA_SECTIONS in shared/intel.ts.
    observed: { ...shapeObserved(obs), sessionList: sids.map((sid, i) => shapeSession(sid, toObj(sessRows[i]))).filter((s) => s.start !== undefined), events },
    voluntary: prof.at ? { ...voluntaryRest, services: services ? services.split(",") : [], updatedAt: num(at) } : null,
    // Derived on every read from the event log (never stored). Behavioural estimate — see ESTIMATE_BASIS.
    estimates: computeEstimates({
      events: events as StoredEvent[],
      logCap: LIMITS.EVENTS_PER_VISITOR,
      voluntary: prof.at ? { role: prof.role, services: services ? services.split(",") : [], budget: prof.budget, start: prof.start, build: prof.build } : null,
    }),
    crm: Object.keys(crm).length ? crm : null,
    // Lead score: an internal sales estimate, also derived on read (see shared/intelLeads.ts).
    lead: scoreLead({
      events: events as StoredEvent[], sessions: num(obs.visits) ?? 0, status: (LEAD_STATUSES as readonly string[]).includes(crm.status) ? (crm.status as LeadStatus) : "none",
      voluntary: prof.at && consent[0]?.p ? { role: prof.role, budget: prof.budget, start: prof.start, name: prof.name, email: prof.email, whatsapp: prof.whatsapp } : null,
    }),
  };
}

export async function listLive(kv: Kv, now: number) {
  const [sidsR] = await kv.exec([["ZRANGEBYSCORE", K.live, now - LIMITS.LIVE_WINDOW_MS, "+inf", "LIMIT", 0, 100], ["ZREMRANGEBYSCORE", K.live, "-inf", now - LIMITS.LIVE_PRUNE_MS]]);
  const sids = (sidsR as string[]) ?? [];
  if (!sids.length) return [];
  const sess = (await kv.exec(sids.map((sid): Cmd => ["HGETALL", K.session(sid)]))).map(toObj);
  const live = sess.map((s, i) => ({ sid: sids[i], s })).filter((x) => x.s.vid);
  const vids = [...new Set(live.map((x) => x.s.vid))];
  const obsRows = (await kv.exec(vids.map((v): Cmd => ["HGETALL", K.obs(v)]))).map(toObj);
  const obsBy = new Map(vids.map((v, i) => [v, obsRows[i]]));
  return live.map(({ sid, s }) => {
    const o = obsBy.get(s.vid) ?? {};
    return { sid, vid: s.vid, number: num(o.n) ?? null, page: s.pg, source: s.src, device: o.dev, os: o.os, browser: o.br, country: o.ctry, region: o.reg, city: o.city,
      sessionStart: num(s.start), lastActivity: num(s.last), activeSeconds: num(s.act) ?? 0 };
  }).sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
}

export async function listVisitors(kv: Kv, limit: number, offset: number) {
  const [vidsR, total] = await kv.exec([["ZREVRANGEBYSCORE", K.idx, "+inf", "-inf", "LIMIT", offset, limit], ["ZCARD", K.idx]]);
  const vids = (vidsR as string[]) ?? [];
  const rows = vids.length ? (await kv.exec(vids.map((v): Cmd => ["HGETALL", K.obs(v)]))).map(toObj) : [];
  return { total: Number(total), visitors: vids.map((vid, i) => ({ vid, number: num(rows[i].n) ?? null, ...shapeObserved(rows[i]) })) };
}
