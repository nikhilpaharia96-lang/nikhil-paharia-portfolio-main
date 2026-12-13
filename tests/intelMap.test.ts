import test from "node:test";
import assert from "node:assert/strict";
import { buildCtx, mapAnalyticsEvent as map, serviceFromPath, slugKey } from "../src/lib/intel/map.js";
import { validateEvent } from "../shared/intel.js";

const ids = (n: string, e: any) => validateEvent({ id: "abcdefgh", ...e, n }).ok;

test("navigation maps to a page view, plus a service view on service pages only", () => {
  assert.deepEqual(map("page_view", { page_path: "/" }, "/"), { nav: "/", events: [] });
  assert.deepEqual(map("page_view", { page_path: "/services/video-editing" }, "/x"), { nav: "/services/video-editing", events: [{ n: "service_view", p: "/services/video-editing", k: "video-editing" }] });
  assert.equal(map("page_view", { page_path: "/services/not-real" }, "/")!.events.length, 0);
  assert.equal(serviceFromPath("/services/website-development?x=1"), "website-development");
});

test("existing site events map onto the tracked event set", () => {
  const m = (n: string, t: Record<string, string> = {}, p = "/") => map(n, t, p)?.events[0];
  assert.deepEqual(m("scroll_depth_75"), { n: "scroll_depth", v: 75 });
  assert.equal(map("scroll_depth_33", {}, "/"), null);
  assert.deepEqual(m("section_view", { section: "book" }, "/services/ai-x"), { n: "pricing_view", k: "general" });
  assert.deepEqual(m("section_view", { section: "book" }, "/services/digital-marketing"), { n: "pricing_view", k: "digital-marketing" });
  assert.equal(m("section_view", { section: "hero" }), undefined);
  assert.deepEqual(m("contact_click", { contact_method: "whatsapp" }), { n: "contact_click", k: "whatsapp" });
  assert.deepEqual(m("project_card_click", { click_label: "Brand Film: Tea Gardens!" }), { n: "project_open", k: "brand-film-tea-gardens" });
  assert.deepEqual(m("video_card_click", { click_label: "Reel 1" }), { n: "project_open", k: "video-reel-1" });
  assert.deepEqual(m("project_link_click", { click_label: "My Shop" }), { n: "project_view", k: "my-shop" });
  assert.deepEqual(m("funnel_book_click", { service: "video-editing" }), { n: "quote_click", k: "video-editing" });
  assert.deepEqual(m("funnel_book_click", { service: "<script>" }), { n: "quote_click", k: "general" });
  assert.deepEqual(m("funnel_lead_submitted", { service: "digital-marketing" }), { n: "enquiry_submit", k: "digital-marketing" });
  assert.deepEqual(m("contact_form_submitted"), { n: "enquiry_submit", k: "contact_form" });
  assert.deepEqual(m("booking_opened", { service: "website-development" }), { n: "booking_view", k: "website-development" });
  assert.deepEqual(m("booking_payment_started"), { n: "cta_click", k: "booking_pay_start" });
  assert.deepEqual(m("booking_enquiry_sent", { service: "video-editing" }), { n: "enquiry_submit", k: "video-editing" });
  assert.deepEqual(m("social_click", { social_platform: "instagram" }), { n: "outbound_click", k: "instagram" });
});

test("every mapped event passes the SERVER validator", () => {
  const cases: [string, Record<string, string>][] = [["scroll_depth_50", {}], ["contact_click", { contact_method: "email" }], ["project_card_click", { click_label: "A B" }],
    ["funnel_book_click", { service: "video-editing" }], ["funnel_lead_submitted", {}], ["booking_opened", { service: "video-editing" }], ["social_click", { social_platform: "youtube" }]];
  for (const [n, t] of cases) for (const e of map(n, t, "/")!.events) assert.ok(ids(e.n, { p: "/", k: e.k, v: e.v }), n);
});

test("privacy: form and free-text events are ignored; no value from a form can reach an event", () => {
  for (const n of ["funnel_form_started", "funnel_form_invalid", "funnel_form_submit", "funnel_need_selected", "funnel_submit_error", "nav_click", "random_event", "contact_form_message"]) assert.equal(map(n, { fields: "name,email", value: "secret@x.com", message: "hello" }, "/"), null, n);
  const out = JSON.stringify(map("funnel_lead_submitted", { service: "video-editing", name: "Asha", email: "a@b.co", phone: "9999999999" }, "/"));
  assert.ok(!/Asha|a@b\.co|9999999999/.test(out));
  assert.equal(slugKey("  ??  "), "");
  assert.equal(map("project_card_click", { click_label: "???" }, "/"), null);
});

test("session context: coarse facts only; external referrer hostname only; utm captured; internal referrers dropped", () => {
  const c = buildCtx({ search: "?utm_source=ig&utm_medium=social&utm_campaign=diwali&secret=1&email=a@b.co", referrer: "https://l.instagram.com/some/path?token=abc", ownHost: "nikhilpaharia.online", lang: "en-IN", tz: "Asia/Kolkata", width: 390.4, height: 844, touch: 5 });
  assert.deepEqual(c, { lang: "en-IN", tz: "Asia/Kolkata", ref: "l.instagram.com", utm: { source: "ig", medium: "social", campaign: "diwali" }, scr: "390x844", tp: 5 });
  assert.ok(!JSON.stringify(c).includes("token") && !JSON.stringify(c).includes("secret") && !JSON.stringify(c).includes("a@b.co"));
  assert.equal(buildCtx({ search: "", referrer: "https://nikhilpaharia.online/x", ownHost: "nikhilpaharia.online" }).ref, undefined);
  assert.equal(buildCtx({ search: "", referrer: "not a url", ownHost: "x" }).ref, undefined);
});
