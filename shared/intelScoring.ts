/**
 * Interest scoring + intent classification. PURE functions of recorded events (and, for a few signals, the visitor's own
 * voluntary answers). Nothing here is stored: estimates are recomputed on read, so every conclusion can be traced back
 * to the exact events and rules that produced it, and a rule change never leaves stale "facts" in the database.
 *
 * These are BEHAVIOURAL ESTIMATES, never confirmed preferences. Interest scores use observed behaviour only; the
 * visitor's own answers are shown separately (never blended into a score) and only ever add to two intent signals.
 */
import { INTEREST_CATEGORIES, type InterestCategory } from "./intel.js";

export const SCORING_VERSION = "1";
export const ESTIMATE_BASIS = "Behavioural estimate from recorded site activity. It is a guess, not a confirmed fact about the visitor.";

export const INTEREST_LABELS: Record<InterestCategory, string> = {
  website_development: "Website Development", ecommerce_development: "E-commerce Development", digital_marketing: "Digital Marketing",
  video_editing: "Video Editing", graphic_designing: "Graphic Designing", ui_ux_design: "UI/UX Design", ai_automation: "AI Automation",
  cinematography: "Cinematography", business_website: "Business Website", personal_portfolio: "Personal Portfolio", other_services: "Other Services",
};

/** Service page → interest category. (Business Website / Personal Portfolio / Graphic / UI-UX / Other have no service page of their own.) */
export const SERVICE_CATEGORY: Record<string, InterestCategory> = {
  "website-development": "website_development",
  "e-commerce-solutions": "ecommerce_development",
  "digital-marketing": "digital_marketing",
  "video-editing": "video_editing",
  "automation-ai-solutions": "ai_automation",
  "cinematography-video-production": "cinematography",
};

/** Project key (slug of its title; video-showcase items are prefixed "video-") → category. Unknown projects score nothing. */
export const PROJECT_CATEGORY: Record<string, InterestCategory> = {
  studynova: "website_development", abodiverse: "website_development", xarena: "website_development",
  "travel-diaries": "website_development", creatorhub: "website_development", "gopal-krishna-tea": "website_development",
  "video-meghalaya-beyond-clouds": "cinematography", "video-the-taste-of-assam": "cinematography", "video-golden-hour-escape": "cinematography",
  "video-gopal-krishna-tea": "video_editing", "video-a-day-in-my-life": "video_editing", "video-anaya-rohan": "video_editing",
  "video-b-k-jewellers-special-invitation": "video_editing",
};

/** Own-property lookup. Event keys come from visitors, and words like "constructor" or "__proto__" are valid keys, so a plain
 *  `map[key]` could return an inherited function instead of "no match". */
export function own<T>(map: Record<string, T>, key: string | undefined): T | undefined {
  return key !== undefined && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}
export const serviceCategory = (k?: string) => own(SERVICE_CATEGORY, k);
export const projectCategory = (k?: string) => own(PROJECT_CATEGORY, k);

/** The event as stored (see api/_lib/intelStore.ts). */
export interface StoredEvent { i: string; t: number; s: string; n: string; p: string; k?: string; v?: number }
export interface VoluntaryFacts { role?: string; services?: string[]; budget?: string; start?: string; build?: string }

/* ───────────────────────── Interest ───────────────────────── */

type Rule = "service_view" | "service_revisit" | "project_open" | "project_view" | "pricing_view" | "quote_click" | "booking_view" | "faq_expand" | "enquiry_submit";
export const RULES: Record<Rule, { points: number; cap: number; label: string }> = {
  service_view:    { points: 10, cap: 1, label: "Visited the service page" },
  service_revisit: { points: 5,  cap: 3, label: "Came back to the service page" },
  project_open:    { points: 15, cap: 2, label: "Opened a related project" },
  project_view:    { points: 10, cap: 2, label: "Followed a related project link" },
  pricing_view:    { points: 15, cap: 2, label: "Looked at pricing" },
  quote_click:     { points: 30, cap: 2, label: "Clicked to get a quote" },
  booking_view:    { points: 20, cap: 2, label: "Opened the booking form" },
  faq_expand:      { points: 5,  cap: 3, label: "Read an FAQ answer" },
  enquiry_submit:  { points: 50, cap: 1, label: "Submitted an enquiry" },
};

export interface Contribution { rule: Rule; label: string; points: number; at: number; event: string; target?: string; inferredFrom?: "last service viewed in this session" }
export interface InterestResult { category: InterestCategory; label: string; score: number; level: "None" | "Low" | "Medium" | "High"; contributions: Contribution[] }

export const levelOf = (score: number): InterestResult["level"] => (score >= 50 ? "High" : score >= 20 ? "Medium" : score >= 1 ? "Low" : "None");
const asc = (events: StoredEvent[]) => events.map((e, idx) => ({ e, idx })).sort((a, b) => a.e.t - b.e.t || b.idx - a.idx).map((x) => x.e); // input is newest-first

export function scoreInterests(eventsNewestFirst: StoredEvent[]): InterestResult[] {
  const events = asc(eventsNewestFirst);
  const res = new Map<InterestCategory, InterestResult>(INTEREST_CATEGORIES.map((c) => [c, { category: c, label: INTEREST_LABELS[c], score: 0, level: "None", contributions: [] }]));
  const used = new Map<string, number>();                                  // `${category}|${rule}` → times counted
  const lastService = new Map<string, string>();                           // sid → last service slug looked at in that session
  const seenService = new Set<string>();

  const add = (cat: InterestCategory | undefined, rule: Rule, e: StoredEvent, inferred = false) => {
    if (!cat) return;
    const key = `${cat}|${rule}`;
    const n = used.get(key) ?? 0;
    if (n >= RULES[rule].cap) return;                                      // each rule is capped per category so one behaviour cannot inflate a score
    used.set(key, n + 1);
    const r = res.get(cat)!;
    r.score += RULES[rule].points;
    r.contributions.push({ rule, label: RULES[rule].label, points: RULES[rule].points, at: e.t, event: e.n, ...(e.k ? { target: e.k } : {}), ...(inferred ? { inferredFrom: "last service viewed in this session" as const } : {}) });
  };
  const svcCat = serviceCategory;

  for (const e of events) {
    if (e.n === "heartbeat") continue;
    const svc = serviceCategory(e.k) ? e.k : undefined;
    const ctxSvc = svc ?? lastService.get(e.s);
    switch (e.n) {
      case "service_view":
        if (svc) { add(svcCat(svc), seenService.has(svc) ? "service_revisit" : "service_view", e); seenService.add(svc); lastService.set(e.s, svc); }
        break;
      case "pricing_view": case "quote_click":
        if (svc) lastService.set(e.s, svc);
        add(svcCat(ctxSvc), e.n, e, !svc);
        break;
      case "booking_view": case "enquiry_submit": case "faq_expand":
        add(svcCat(ctxSvc), e.n, e, !svc);
        break;
      case "project_open": case "project_view":
        add(projectCategory(e.k), e.n, e);
        break;
    }
  }
  return [...res.values()].map((r) => ({ ...r, level: levelOf(r.score) })).sort((a, b) => b.score - a.score || INTEREST_CATEGORIES.indexOf(a.category) - INTEREST_CATEGORIES.indexOf(b.category));
}

/* ───────────────────────── Intent ───────────────────────── */

export const INTENT_IDS = ["website_developer", "digital_marketing", "video_editing", "comparing_prices", "exploring_portfolio", "business_automation", "potential_client", "student_learner", "general_visitor", "unknown"] as const;
export type IntentId = (typeof INTENT_IDS)[number];
export const INTENT_LABELS: Record<IntentId, string> = {
  website_developer: "Looking for a website developer", digital_marketing: "Searching for digital marketing services", video_editing: "Interested in video editing",
  comparing_prices: "Comparing prices", exploring_portfolio: "Exploring portfolio", business_automation: "Looking for business automation",
  potential_client: "Potential client", student_learner: "Student / learner (self-described)", general_visitor: "General visitor", unknown: "Unknown intent",
};
export interface Signal { text: string; weight: number; source: "observed" | "voluntary" }
export interface IntentResult { id: IntentId; label: string; confidence: number; level: "Low" | "Medium" | "High"; signals: Signal[] }
const confLevel = (c: number): IntentResult["level"] => (c >= 0.7 ? "High" : c >= 0.4 ? "Medium" : "Low");

export interface Estimates {
  version: string;
  basis: string;
  eventsConsidered: number;
  /** True when the stored event log was full, so older activity is not reflected. */
  truncated: boolean;
  interests: InterestResult[];
  intent: { primary: IntentResult; others: IntentResult[] };
}

const GROUPS: Partial<Record<IntentId, { cats: InterestCategory[]; services: string[] }>> = {
  website_developer: { cats: ["website_development", "ecommerce_development", "business_website", "personal_portfolio"], services: ["website-development", "e-commerce-solutions"] },
  digital_marketing: { cats: ["digital_marketing"], services: ["digital-marketing"] },
  video_editing: { cats: ["video_editing", "cinematography"], services: ["video-editing", "cinematography-video-production"] },
  business_automation: { cats: ["ai_automation"], services: ["automation-ai-solutions"] },
};

export function computeEstimates(input: { events: StoredEvent[]; voluntary?: VoluntaryFacts | null; logCap?: number }): Estimates {
  const real = input.events.filter((e) => e.n !== "heartbeat");
  const interests = scoreInterests(real);
  const score = (cats: InterestCategory[]) => cats.reduce((a, c) => a + (interests.find((i) => i.category === c)?.score ?? 0), 0);
  const v = input.voluntary ?? null;

  const sessions = new Set(real.map((e) => e.s));
  const has = (n: string) => real.some((e) => e.n === n);
  const pricingEvents = real.filter((e) => e.n === "pricing_view" || e.n === "quote_click");
  const pricedServices = new Set(pricingEvents.map((e) => e.k).filter((k): k is string => !!k && k !== "general"));
  const pricingSessions = new Set(real.filter((e) => e.n === "pricing_view").map((e) => e.s));
  const projects = new Set(real.filter((e) => e.n === "project_open" || e.n === "project_view").map((e) => e.k));
  const hasQuote = has("quote_click"), hasEnquiry = has("enquiry_submit"), hasBooking = has("booking_view"), hasContact = has("contact_click");

  const out: IntentResult[] = [];
  const push = (id: IntentId, signals: Signal[], cap = 0.95) => {
    const raw = signals.reduce((a, s) => a + s.weight, 0);
    if (raw <= 0) return;
    const strong = hasQuote || hasEnquiry || hasBooking;
    const limit = real.length < 3 && !strong && id !== "student_learner" ? Math.min(cap, 0.5) : cap;   // very little activity → never "confident"
    const confidence = Math.round(Math.min(limit, raw) * 100) / 100;
    out.push({ id, label: INTENT_LABELS[id], confidence, level: confLevel(confidence), signals });
  };
  const sig = (cond: boolean, text: string, weight: number, source: Signal["source"] = "observed"): Signal[] => (cond ? [{ text, weight, source }] : []);

  for (const [id, g] of Object.entries(GROUPS) as [IntentId, { cats: InterestCategory[]; services: string[] }][]) {
    const s = score(g.cats);
    const own = (n: string) => real.some((e) => e.n === n && e.k && g.services.includes(e.k));
    push(id, [
      ...sig(s >= 50, `Interest score ${s} (High) across ${g.cats.map((c) => INTEREST_LABELS[c]).join(" / ")}`, 0.6),
      ...sig(s >= 20 && s < 50, `Interest score ${s} (Medium) across ${g.cats.map((c) => INTEREST_LABELS[c]).join(" / ")}`, 0.4),
      ...sig(s >= 10 && s < 20, `Interest score ${s} (Low) across ${g.cats.map((c) => INTEREST_LABELS[c]).join(" / ")}`, 0.25),
      ...sig(own("pricing_view"), "Looked at pricing for this service", 0.15),
      ...sig(own("quote_click"), "Clicked to get a quote for this service", 0.15),
    ]);
  }
  push("comparing_prices", [
    ...sig(pricingEvents.length > 0, "Looked at pricing", 0.2),
    ...sig(pricedServices.size >= 2, `Looked at pricing for ${pricedServices.size} different services`, 0.5),
    ...sig(pricingSessions.size >= 2, `Came back to pricing in ${pricingSessions.size} separate sessions`, 0.2),
    ...sig(hasQuote, "Clicked to get a quote", 0.1),
  ]);
  push("exploring_portfolio", [
    ...sig(projects.size >= 1, `Opened ${projects.size} project(s)`, 0.25),
    ...sig(projects.size >= 3, "Opened 3 or more different projects", 0.25),
    ...sig(projects.size >= 5, "Opened 5 or more different projects", 0.15),
  ], 0.8);
  push("potential_client", [
    ...sig(hasEnquiry, "Submitted an enquiry", 0.6),
    ...sig(hasQuote, "Clicked to get a quote", 0.45),
    ...sig(hasBooking, "Opened the booking form", 0.3),
    ...sig(hasContact, "Used a contact option", 0.2),
    ...sig(pricingEvents.length > 0, "Looked at pricing", 0.15),
    ...sig(!!v?.budget, "Shared a budget range (their own answer)", 0.1, "voluntary"),
    ...sig(!!v?.start && v.start !== "just_exploring", "Said they plan to start soon (their own answer)", 0.1, "voluntary"),
  ]);
  // Student is NEVER inferred from behaviour — only if the visitor said so.
  push("student_learner", [...sig(v?.role === "student", "Described themselves as a student", 0.7, "voluntary")], 0.7);

  out.sort((a, b) => b.confidence - a.confidence);
  const best = out[0];
  let primary: IntentResult;
  if (best && best.confidence >= 0.3) primary = best;
  else if (real.length > 0) primary = { id: "general_visitor", label: INTENT_LABELS.general_visitor, confidence: 0.5, level: "Medium", signals: [{ text: `${real.length} recorded action(s), none pointing to a specific need`, weight: 0.5, source: "observed" }] };
  else primary = { id: "unknown", label: INTENT_LABELS.unknown, confidence: 0, level: "Low", signals: [{ text: "No recorded activity to base a guess on", weight: 0, source: "observed" }] };

  return {
    version: SCORING_VERSION, basis: ESTIMATE_BASIS, eventsConsidered: real.length,
    truncated: !!input.logCap && input.events.length >= input.logCap,
    interests, intent: { primary, others: out.filter((r) => r.id !== primary.id && r.confidence >= 0.3).slice(0, 4) },
  };
}
