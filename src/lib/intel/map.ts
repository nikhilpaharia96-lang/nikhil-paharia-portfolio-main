/**
 * Maps the site's EXISTING analytics events (the names passed to track() in src/lib/analytics.ts) onto the
 * whitelisted visitor-intelligence events. Pure and DOM-free, so it is unit-tested.
 *
 * Anything not listed here is ignored — in particular the lead-funnel form events (funnel_form_*) and anything that
 * could carry what a visitor typed. Keys are fixed labels or slugs of project titles, never user input.
 */
import { SERVICE_SLUGS } from "../../../shared/servicePricing.js";
import type { EventName } from "../../../shared/intel.js";

export interface MappedEvent { n: EventName; p?: string; k?: string; v?: number }
export interface Mapped {
  /** Set for a navigation: the tracker starts a new page view for this path. */
  nav?: string;
  events: MappedEvent[];
}

export const slugKey = (s: string | undefined): string =>
  (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);

export function serviceFromPath(path: string): string | undefined {
  const m = /^\/services\/([a-z0-9-]+)\/?$/.exec(path.split(/[?#]/)[0]);
  return m && (SERVICE_SLUGS as readonly string[]).includes(m[1]) ? m[1] : undefined;
}
const asService = (s: string | undefined) => (s && (SERVICE_SLUGS as readonly string[]).includes(s) ? s : undefined);

export function mapAnalyticsEvent(name: string, tags: Record<string, string | undefined>, currentPath: string): Mapped | null {
  const one = (e: MappedEvent): Mapped => ({ events: [e] });

  if (name === "page_view") {
    const path = tags.page_path || currentPath;
    const svc = serviceFromPath(path);
    return { nav: path, events: svc ? [{ n: "service_view", p: path, k: svc }] : [] };
  }
  const depth = /^scroll_depth_(25|50|75|100)$/.exec(name);
  if (depth) return one({ n: "scroll_depth", v: Number(depth[1]) });

  switch (name) {
    case "section_view": {
      // On a service page the "Pricing & payment" block is <section id="book">.
      if (tags.section === "book") return one({ n: "pricing_view", k: serviceFromPath(currentPath) ?? "general" });
      return null;
    }
    case "contact_click": {
      const m = tags.contact_method;
      return m && /^[a-z_]{2,20}$/.test(m) ? one({ n: "contact_click", k: m }) : null;
    }
    case "social_click":
      return tags.social_platform && /^[a-z]{1,20}$/.test(tags.social_platform) ? one({ n: "outbound_click", k: tags.social_platform }) : null;
    case "project_card_click":   // website / app portfolio (Projects.tsx)
      return slugKey(tags.click_label) ? one({ n: "project_open", k: slugKey(tags.click_label) }) : null;
    case "video_card_click":     // video showcase: prefixed, because a title like "Gopal Krishna Tea" exists in both lists
      return slugKey(tags.click_label) ? one({ n: "project_open", k: `video-${slugKey(tags.click_label)}`.slice(0, 59) }) : null;
    case "project_link_click":
      return slugKey(tags.click_label) ? one({ n: "project_view", k: slugKey(tags.click_label) }) : null;
    case "funnel_launcher_click":
      return one({ n: "cta_click", k: "funnel_launcher" });
    case "funnel_whatsapp_click":
      return one({ n: "contact_click", k: "whatsapp" });
    case "funnel_brochure_download":
      return one({ n: "cta_click", k: "brochure_download" });
    case "funnel_book_click":
      return one({ n: "quote_click", k: asService(tags.service) ?? "general" });
    case "funnel_lead_submitted":
      return one({ n: "enquiry_submit", ...(asService(tags.service) ? { k: asService(tags.service) } : {}) });
    case "contact_form_submitted":
      return one({ n: "enquiry_submit", k: "contact_form" });
    case "booking_opened":
      return one({ n: "booking_view", ...(asService(tags.service) ? { k: asService(tags.service) } : {}) });
    case "booking_payment_started":
      return one({ n: "cta_click", k: "booking_pay_start" });
    case "booking_enquiry_sent":
      return one({ n: "enquiry_submit", ...(asService(tags.service) ? { k: asService(tags.service) } : {}) });
    default:
      return null;
  }
}

/** Browser context for a new session. Only coarse, non-identifying facts. The caller passes plain values (testable). */
export function buildCtx(i: {
  search: string; referrer: string; ownHost: string; lang?: string; tz?: string; width?: number; height?: number; touch?: number;
}): Record<string, unknown> {
  const params = new URLSearchParams(i.search);
  let ref: string | undefined;
  try {
    const h = i.referrer ? new URL(i.referrer).hostname.toLowerCase() : "";
    if (h && h !== i.ownHost.toLowerCase()) ref = h;     // external referrers only, hostname only (no path / query)
  } catch { /* malformed referrer */ }
  const utm: Record<string, string> = {};
  for (const k of ["source", "medium", "campaign", "term", "content"]) {
    const v = params.get(`utm_${k}`);
    if (v) utm[k] = v;
  }
  return {
    lang: i.lang, tz: i.tz, ref, utm,
    scr: i.width && i.height ? `${Math.round(i.width)}x${Math.round(i.height)}` : undefined,
    tp: i.touch,
  };
}
