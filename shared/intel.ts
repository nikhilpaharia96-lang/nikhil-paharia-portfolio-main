/**
 * Visitor-intelligence: shared constants, types and strict validators.
 *
 * Used by BOTH the browser tracker (Stage 3) and the Vercel functions. Nothing here is secret.
 * The server never trusts the browser: every incoming field is re-validated with these functions.
 *
 * DATA SEPARATION (never mix these three in storage or in the UI):
 *   1. OBSERVED   — technical / behavioural facts the server or browser measured (device, pages, events).
 *   2. VOLUNTARY  — answers the visitor typed in themselves (questionnaire, name, email, WhatsApp).
 *   3. ESTIMATES  — interest / intent / lead scores computed by us. Behavioural estimates, NOT confirmed facts.
 */
import { SERVICE_SLUGS } from "./servicePricing.js";

export const INTEL_POLICY_VERSION = "2026-12-09";

export const DATA_SECTIONS = {
  observed: "Automatically observed (technical and behavioural)",
  voluntary: "Provided by the visitor",
  estimates: "System-generated estimate — behavioural guess, not a confirmed fact",
} as const;

/* ───────────────────────── Enumerations ───────────────────────── */

export const INTEREST_CATEGORIES = [
  "website_development", "ecommerce_development", "digital_marketing", "video_editing", "graphic_designing",
  "ui_ux_design", "ai_automation", "cinematography", "business_website", "personal_portfolio", "other_services",
] as const;
export type InterestCategory = (typeof INTEREST_CATEGORIES)[number];

export const ROLES = ["student", "business_owner", "entrepreneur", "freelancer", "working_professional", "content_creator", "agency_owner", "other"] as const;
export const BUILDS = ["business_website", "ecommerce_store", "portfolio", "mobile_app", "marketing_campaign", "video_project", "ai_automation", "other"] as const;
export const BUDGETS = ["under_5k", "5k_10k", "10k_25k", "25k_50k", "50k_plus"] as const;
export const STARTS = ["immediately", "within_7_days", "within_30_days", "within_3_months", "just_exploring"] as const;

export const EVENT_NAMES = [
  "page_view", "service_view", "project_view", "project_open", "pricing_view", "cta_click", "quote_click",
  "contact_click", "faq_expand", "booking_view", "enquiry_submit", "outbound_click", "scroll_depth", "heartbeat",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/** Events that must carry a target key (`k`). Service-type events must use a known service slug. */
const KEY_REQUIRED: ReadonlySet<string> = new Set(["service_view", "project_view", "project_open", "faq_expand", "cta_click", "contact_click", "outbound_click"]);
const SERVICE_KEYED: ReadonlySet<string> = new Set(["service_view", "pricing_view", "quote_click"]);
export const SCROLL_DEPTHS = [25, 50, 75, 100] as const;

/* ───────────────────────── Primitives ───────────────────────── */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const inList = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

export const isVid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
export const isSid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{16,32}$/.test(v);
const isEventId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{8,24}$/i.test(v);

const STATIC_PATHS: ReadonlySet<string> = new Set(["/", "/guwahati", "/payment", "/booking/return", "/privacy"]);

/**
 * Collapse any URL path onto a small known set so a malicious client cannot create unlimited distinct
 * "pages" (which would inflate storage). Unknown paths are counted as "/other".
 */
export function normalizePath(p: unknown): string {
  if (typeof p !== "string") return "/other";
  const path = p.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (STATIC_PATHS.has(path)) return path;
  const m = /^\/services\/([a-z0-9-]{1,60})$/.exec(path);
  if (m && (SERVICE_SLUGS as readonly string[]).includes(m[1])) return path;
  return "/other";
}

const cleanText = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
  return s || undefined;
};

/* ───────────────────────── Browser context (sent once per session) ───────────────────────── */

export interface SafeCtx {
  lang?: string;
  tz?: string;
  scr?: string;
  ref?: string;
  tp?: number;
  utm?: Partial<Record<"source" | "medium" | "campaign" | "term" | "content", string>>;
}

export function sanitizeCtx(raw: unknown): SafeCtx {
  if (!isObj(raw)) return {};
  const ctx: SafeCtx = {};
  if (typeof raw.lang === "string" && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,2}$/.test(raw.lang) && raw.lang.length <= 20) ctx.lang = raw.lang;
  if (typeof raw.tz === "string" && raw.tz.length <= 50 && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(raw.tz)) ctx.tz = raw.tz;
  if (typeof raw.scr === "string") {
    const m = /^(\d{3,5})x(\d{3,5})$/.exec(raw.scr);
    if (m && +m[1] >= 200 && +m[1] <= 10000 && +m[2] >= 200 && +m[2] <= 10000) ctx.scr = raw.scr;
  }
  if (typeof raw.ref === "string" && /^[a-z0-9.-]{1,120}$/i.test(raw.ref)) ctx.ref = raw.ref.toLowerCase();
  if (typeof raw.tp === "number" && Number.isInteger(raw.tp) && raw.tp >= 0 && raw.tp <= 20) ctx.tp = raw.tp;
  if (isObj(raw.utm)) {
    const utm: NonNullable<SafeCtx["utm"]> = {};
    for (const k of ["source", "medium", "campaign", "term", "content"] as const) {
      const v = raw.utm[k];
      if (typeof v === "string" && /^[\w .+~:-]{1,60}$/.test(v)) utm[k] = v.trim();
    }
    if (Object.keys(utm).length) ctx.utm = utm;
  }
  return ctx;
}

/* ───────────────────────── Events ───────────────────────── */

export interface ValidEvent {
  id: string;
  n: EventName;
  p: string;
  k?: string;
  v?: number;
}

export function validateEvent(raw: unknown): Result<ValidEvent> {
  if (!isObj(raw)) return fail("Event must be an object.");
  if (!inList(EVENT_NAMES, raw.n)) return fail("Unknown event name.");
  const n = raw.n;
  if (!isEventId(raw.id)) return fail("Invalid event id.");
  const ev: ValidEvent = { id: raw.id, n, p: normalizePath(raw.p ?? "/") };

  if (raw.k !== undefined && raw.k !== null) {
    if (typeof raw.k !== "string") return fail("Invalid key.");
    if (SERVICE_KEYED.has(n)) {
      if (!(SERVICE_SLUGS as readonly string[]).includes(raw.k) && raw.k !== "general") return fail("Unknown service.");
    } else if (!/^[a-z0-9][a-z0-9_.:-]{0,59}$/.test(raw.k)) return fail("Invalid key.");
    ev.k = raw.k;
  }
  if (KEY_REQUIRED.has(n) && !ev.k) return fail("This event needs a key.");
  if (n === "service_view" && ev.k === "general") return fail("service_view needs a service.");

  if (n === "scroll_depth") {
    if (!inList(SCROLL_DEPTHS.map(String) as readonly string[], String(raw.v))) return fail("Invalid scroll depth.");
    ev.v = Number(raw.v);
  } else if (raw.v !== undefined && raw.v !== null) return fail("This event takes no value.");
  return { ok: true, value: ev };
}

export const MAX_BATCH = 20;

export interface CollectInput {
  vid: string;
  sid: string;
  ctx: SafeCtx;
  events: ValidEvent[];
  rejected: number;
}

export function validateCollect(body: Record<string, unknown>): Result<CollectInput> {
  if (!isVid(body.vid)) return fail("Invalid visitor id.");
  if (!isSid(body.sid)) return fail("Invalid session id.");
  if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > MAX_BATCH) return fail(`Send 1-${MAX_BATCH} events.`);
  const events: ValidEvent[] = [];
  let rejected = 0;
  for (const raw of body.events) {
    const r = validateEvent(raw);
    if (r.ok) events.push(r.value);
    else rejected++;
  }
  if (!events.length) return fail("No valid events.");
  return { ok: true, value: { vid: body.vid, sid: body.sid, ctx: sanitizeCtx(body.ctx), events, rejected } };
}

/* ───────────────────────── Consent ───────────────────────── */

export interface ConsentChoice { analytics: boolean; personalization: boolean; location: boolean; src: "banner" | "center" }

export function validateConsent(body: Record<string, unknown>): Result<ConsentChoice & { vid: string }> {
  if (!isVid(body.vid)) return fail("Invalid visitor id.");
  for (const k of ["analytics", "personalization", "location"] as const) {
    if (typeof body[k] !== "boolean") return fail(`"${k}" must be true or false.`);
  }
  if (body.src !== "banner" && body.src !== "center") return fail("Invalid source.");
  return { ok: true, value: { vid: body.vid, analytics: body.analytics as boolean, personalization: body.personalization as boolean, location: body.location as boolean, src: body.src } };
}

/* ───────────────────────── Voluntary profile ───────────────────────── */

export interface VoluntaryProfile {
  role?: (typeof ROLES)[number];
  services?: InterestCategory[];
  build?: (typeof BUILDS)[number];
  budget?: (typeof BUDGETS)[number];
  start?: (typeof STARTS)[number];
  name?: string;
  email?: string;
  whatsapp?: string;
}

export function validateProfile(raw: unknown): Result<VoluntaryProfile> {
  if (!isObj(raw)) return fail("Invalid profile.");
  const p: VoluntaryProfile = {};
  const enums: [keyof VoluntaryProfile, readonly string[]][] = [["role", ROLES], ["build", BUILDS], ["budget", BUDGETS], ["start", STARTS]];
  for (const [key, list] of enums) {
    const v = raw[key];
    if (v === undefined || v === null || v === "") continue;
    if (!inList(list, v)) return fail(`Invalid ${key}.`);
    (p as Record<string, unknown>)[key] = v;
  }
  if (raw.services !== undefined && raw.services !== null) {
    if (!Array.isArray(raw.services) || raw.services.length > INTEREST_CATEGORIES.length) return fail("Invalid services.");
    const set = new Set<InterestCategory>();
    for (const s of raw.services) {
      if (!inList(INTEREST_CATEGORIES, s)) return fail("Invalid services.");
      set.add(s);
    }
    if (set.size) p.services = [...set];
  }
  if (raw.name !== undefined && raw.name !== null && raw.name !== "") {
    const name = cleanText(raw.name, 80);
    if (!name) return fail("Invalid name.");
    p.name = name;
  }
  if (raw.email !== undefined && raw.email !== null && raw.email !== "") {
    const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
    if (email.length > 120 || !/^[^\s@<>]{1,64}@[^\s@<>]{1,200}\.[^\s@<>]{2,}$/.test(email)) return fail("Invalid email.");
    p.email = email;
  }
  if (raw.whatsapp !== undefined && raw.whatsapp !== null && raw.whatsapp !== "") {
    const digits = typeof raw.whatsapp === "string" ? raw.whatsapp.replace(/[\s+()-]/g, "") : "";
    if (!/^\d+$/.test(digits)) return fail("Invalid WhatsApp number.");
    if (/^[6-9]\d{9}$/.test(digits)) p.whatsapp = `91${digits}`; // 10-digit Indian mobile
    else if (/^\d{11,15}$/.test(digits)) p.whatsapp = digits;    // already has a country code
    else return fail("Invalid WhatsApp number.");
  }
  return { ok: true, value: p };
}
