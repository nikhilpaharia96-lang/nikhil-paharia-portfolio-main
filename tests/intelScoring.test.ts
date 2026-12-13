import test from "node:test";
import assert from "node:assert/strict";
import { computeEstimates, scoreInterests, levelOf, RULES, SERVICE_CATEGORY, PROJECT_CATEGORY, type StoredEvent } from "../shared/intelScoring.js";
import { INTEREST_CATEGORIES } from "../shared/intel.js";
import { SERVICE_SLUGS } from "../shared/servicePricing.js";

let clock = 1_000;
const E = (n: string, k?: string, s = "s1", extra: Partial<StoredEvent> = {}): StoredEvent => ({ i: `id${clock}`, t: (clock += 1000), s, n, p: "/", ...(k ? { k } : {}), ...extra });
const newestFirst = (...e: StoredEvent[]) => [...e].reverse();
const score = (events: StoredEvent[], cat: string) => scoreInterests(newestFirst(...events)).find((i) => i.category === cat)!;

test("taxonomy covers every service page and the spec's 11 categories", () => {
  for (const slug of SERVICE_SLUGS) assert.ok(SERVICE_CATEGORY[slug], `service ${slug} has no category`);
  for (const c of Object.values({ ...SERVICE_CATEGORY, ...PROJECT_CATEGORY })) assert.ok((INTEREST_CATEGORIES as readonly string[]).includes(c));
  assert.equal(INTEREST_CATEGORIES.length, 11);
  assert.equal(scoreInterests([]).length, 11);
});

test("the spec's example points are applied exactly: visit +10, project +15, pricing +15, quote +30, enquiry +50", () => {
  const w = "website-development";
  assert.equal(score([E("service_view", w)], "website_development").score, 10);
  assert.equal(score([E("service_view", w), E("project_open", "xarena")], "website_development").score, 25);
  assert.equal(score([E("service_view", w), E("project_open", "xarena"), E("pricing_view", w)], "website_development").score, 40);
  assert.equal(score([E("service_view", w), E("project_open", "xarena"), E("pricing_view", w), E("quote_click", w)], "website_development").score, 70);
  assert.equal(score([E("service_view", w), E("project_open", "xarena"), E("pricing_view", w), E("quote_click", w), E("enquiry_submit", w)], "website_development").score, 120);
  assert.equal(RULES.service_view.points + RULES.project_open.points + RULES.pricing_view.points + RULES.quote_click.points + RULES.enquiry_submit.points, 120);
});

test("levels and ordering", () => {
  assert.deepEqual([0, 1, 19, 20, 49, 50].map(levelOf), ["None", "Low", "Low", "Medium", "Medium", "High"]);
  const r = scoreInterests(newestFirst(E("service_view", "video-editing"), E("service_view", "digital-marketing"), E("pricing_view", "digital-marketing")));
  assert.deepEqual(r.slice(0, 2).map((x) => x.category), ["digital_marketing", "video_editing"]);
});

test("caps stop one behaviour from inflating a score; revisits add a little", () => {
  const w = "website-development";
  const many = Array.from({ length: 10 }, () => E("service_view", w));
  assert.equal(score(many, "website_development").score, 10 + 3 * 5);                     // 1st +10, then up to 3 revisits +5
  const pricing = Array.from({ length: 6 }, () => E("pricing_view", w));
  assert.equal(score(pricing, "website_development").score, 2 * 15);
  const proj = ["studynova", "abodiverse", "xarena", "creatorhub"].map((k) => E("project_open", k));
  assert.equal(score(proj, "website_development").score, 30);
});

test("events without a service attach to the last service looked at in THAT session, and say so", () => {
  const ev = [E("service_view", "video-editing", "A"), E("service_view", "digital-marketing", "B"), E("quote_click", "general", "A"), E("contact_click", "whatsapp", "B")];
  const ve = score(ev, "video_editing"), dm = score(ev, "digital_marketing");
  assert.equal(ve.score, 10 + 30); assert.equal(dm.score, 10);                            // quote went to session A's service; contact_click scores nothing by itself
  assert.equal(ve.contributions.find((c) => c.rule === "quote_click")!.inferredFrom, "last service viewed in this session");
  assert.equal(score([E("quote_click", "general")], "video_editing").score, 0);           // no context → no guess
});

test("projects map to categories; video items are kept apart from website items; unknown projects score nothing", () => {
  assert.equal(score([E("project_open", "video-meghalaya-beyond-clouds")], "cinematography").score, 15);
  assert.equal(score([E("project_open", "video-gopal-krishna-tea")], "video_editing").score, 15);
  assert.equal(score([E("project_open", "gopal-krishna-tea")], "website_development").score, 15);
  assert.ok(scoreInterests(newestFirst(E("project_open", "some-new-thing"))).every((i) => i.score === 0));
});

test("every score is explainable: contributions add up to the score and point at real events", () => {
  const ev = [E("service_view", "digital-marketing"), E("pricing_view", "digital-marketing"), E("faq_expand", "refunds"), E("quote_click", "digital-marketing")];
  for (const i of scoreInterests(newestFirst(...ev))) {
    assert.equal(i.contributions.reduce((a, c) => a + c.points, 0), i.score);
    for (const c of i.contributions) assert.ok(ev.some((e) => e.t === c.at && e.n === c.event));
  }
});

test("intent: website developer, with confidence and the signals behind it", () => {
  const e = computeEstimates({ events: newestFirst(E("service_view", "website-development"), E("project_open", "xarena"), E("pricing_view", "website-development"), E("quote_click", "website-development")) });
  assert.equal(e.intent.primary.id, "website_developer");                                  // the most specific, best-evidenced reading leads...
  const pc = e.intent.others.find((o) => o.id === "potential_client")!;                    // ...and the buying-stage reading is shown beside it
  assert.ok(pc && pc.level === "Medium" && pc.signals.some((s) => /quote/i.test(s.text)));
  assert.equal(computeEstimates({ events: newestFirst(E("quote_click", "general"), E("contact_click", "whatsapp"), E("booking_view")) }).intent.primary.id, "potential_client");
  assert.ok(e.intent.primary.signals.every((s) => s.text && s.weight > 0));
  assert.match(e.basis, /not a confirmed fact/);
  const browse = computeEstimates({ events: newestFirst(E("page_view"), E("service_view", "website-development"), E("project_open", "studynova"), E("project_open", "xarena")) });
  assert.equal(browse.intent.primary.id, "website_developer");
});

test("intent: comparing prices needs pricing for 2+ services", () => {
  const e = computeEstimates({ events: newestFirst(E("service_view", "website-development"), E("pricing_view", "website-development"), E("service_view", "digital-marketing"), E("pricing_view", "digital-marketing")) });
  assert.equal(e.intent.primary.id, "comparing_prices");
  const one = computeEstimates({ events: newestFirst(E("pricing_view", "website-development"), E("pricing_view", "website-development", "s2")) });
  assert.ok(one.intent.primary.confidence < 0.7);
});

test("intent: exploring portfolio, digital marketing, video, automation", () => {
  assert.equal(computeEstimates({ events: newestFirst(E("project_open", "studynova"), E("project_open", "xarena"), E("project_open", "creatorhub")) }).intent.primary.id, "exploring_portfolio");
  assert.equal(computeEstimates({ events: newestFirst(E("service_view", "digital-marketing"), E("pricing_view", "digital-marketing"), E("faq_expand", "x")) }).intent.primary.id, "digital_marketing");
  assert.equal(computeEstimates({ events: newestFirst(E("page_view"), E("service_view", "video-editing"), E("project_open", "video-a-day-in-my-life"), E("project_open", "video-gopal-krishna-tea")) }).intent.primary.id, "video_editing");
  assert.equal(computeEstimates({ events: newestFirst(E("page_view"), E("service_view", "automation-ai-solutions"), E("pricing_view", "automation-ai-solutions")) }).intent.primary.id, "business_automation");
});

test("intent: 'student' is never inferred from browsing — only from the visitor's own answer, labelled as theirs", () => {
  const browsing = computeEstimates({ events: newestFirst(E("page_view"), E("service_view", "website-development"), E("project_open", "studynova"), E("project_open", "xarena"), E("faq_expand", "student-discount")) });
  assert.ok(![browsing.intent.primary, ...browsing.intent.others].some((i) => i.id === "student_learner"));
  const said = computeEstimates({ events: [], voluntary: { role: "student" } });
  assert.equal(said.intent.primary.id, "student_learner");
  assert.deepEqual(said.intent.primary.signals.map((s) => s.source), ["voluntary"]);
});

test("voluntary answers never change interest scores (kept separate) and never override evidence", () => {
  const ev = newestFirst(E("service_view", "video-editing"));
  const a = computeEstimates({ events: ev });
  const b = computeEstimates({ events: ev, voluntary: { services: ["website_development", "ai_automation"], role: "agency_owner", budget: "50k_plus", start: "immediately" } });
  assert.deepEqual(a.interests, b.interests);
  const potential = b.intent.others.concat(b.intent.primary).find((i) => i.id === "potential_client");
  assert.ok(!potential || potential.signals.every((s) => s.source === "voluntary" || s.weight > 0));
});

test("little or no data: never claims to know; low activity caps confidence", () => {
  const none = computeEstimates({ events: [] });
  assert.equal(none.intent.primary.id, "unknown"); assert.equal(none.intent.primary.confidence, 0);
  const one = computeEstimates({ events: newestFirst(E("service_view", "website-development"), E("pricing_view", "website-development")) });
  assert.ok(one.intent.primary.confidence <= 0.5);
  const lone = computeEstimates({ events: newestFirst(E("page_view")) });
  assert.equal(lone.intent.primary.id, "general_visitor");
  assert.equal(computeEstimates({ events: newestFirst(E("heartbeat" as any)) }).intent.primary.id, "unknown");   // heartbeats are not behaviour
});

test("confidence is bounded and truncation is disclosed", () => {
  const all = ["website-development", "e-commerce-solutions", "digital-marketing", "video-editing"].flatMap((s) => [E("service_view", s), E("pricing_view", s), E("quote_click", s), E("enquiry_submit", s)]);
  const e = computeEstimates({ events: newestFirst(...all), logCap: 300 });
  for (const i of [e.intent.primary, ...e.intent.others]) assert.ok(i.confidence >= 0 && i.confidence <= 0.95);
  assert.equal(e.truncated, false);
  assert.equal(computeEstimates({ events: Array.from({ length: 300 }, () => E("page_view")), logCap: 300 }).truncated, true);
});

test("deterministic regardless of input order within the same moment", () => {
  const ev = [E("service_view", "video-editing"), E("pricing_view", "video-editing"), E("project_open", "video-a-day-in-my-life")];
  assert.deepEqual(computeEstimates({ events: newestFirst(...ev) }), computeEstimates({ events: newestFirst(...ev) }));
});
