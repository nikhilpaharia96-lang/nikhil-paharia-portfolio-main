import { istToday } from "../../shared/booking.js";
import { SERVICE_PRICES, SERVICE_SLUGS, computeQuote, formatINR, normalizeSplit, validateTotal } from "../../shared/servicePricing.js";
import { listProspects } from "./prospects.js";
import { isProspectDue } from "../../shared/prospects.js";
import { businessOverview, globalSearch, listTasks } from "./os.js";
import { getStore } from "./bookingStore.js";
import { computeStats, amountPaid } from "./adminService.js";
import { bookingRef } from "../../shared/booking.js";

/**
 * AI Command Center, phase 1: a rule-based router. It understands English / Hinglish commands, answers ONLY from the real
 * database through the same read-models the MCP tools use, and never invents numbers. A free-form LLM can be plugged in later
 * behind the same `runCommand` function.
 */

export type Block =
  | { type: "text"; text: string }
  | { type: "list"; title?: string; items: { title: string; sub?: string; tag?: string }[]; empty?: string }
  | { type: "stats"; items: { label: string; value: string }[] };
export interface CommandResult { intent: string; reply: string; blocks: Block[] }

const inr = (n: number) => formatINR(n);
const has = (t: string, ...w: RegExp[]) => w.some((r) => r.test(t));

export const COMMAND_EXAMPLES = [
  "Show today's pending follow-ups",
  "Show pending payments",
  "What should I focus on today?",
  "Analyse my business performance",
  "Show all active projects",
  "Generate my weekly business report",
  "Create a quotation for ₹15,000",
  "Find Rahul",
];

export async function runCommand(raw: string, now = Date.now()): Promise<CommandResult> {
  const text = raw.trim().slice(0, 300);
  const t = text.toLowerCase();
  const today = istToday(now);

  // quotation maths: "create a quotation for ₹15,000 [website]"
  const q = /(quot|quote|estimate)/.test(t) && /(?:₹|rs\.?|inr)?\s*(\d[\d,]{2,8})/.exec(t.replace(/\d+\s*(day|din)/g, ""));
  if (q) {
    const total = Number(q[1].replace(/,/g, ""));
    const slug = SERVICE_SLUGS.find((s) => t.includes(s.split("-")[0])) ?? (/(reel|edit|video)/.test(t) ? "video-editing" : /(seo|ads|marketing)/.test(t) ? "digital-marketing" : "website-development");
    const err = validateTotal(slug, total);
    if (err) return { intent: "quote", reply: err, blocks: [{ type: "text", text: err }] };
    const s = computeQuote(total, normalizeSplit(process.env.BOOKING_TOKEN_PERCENT, process.env.START_ADVANCE_PERCENT));
    return {
      intent: "quote", reply: `Payment split for ${SERVICE_PRICES[slug].title}, total ${inr(total)}.`,
      blocks: [{ type: "stats", items: [{ label: "Total", value: inr(s.total) }, { label: `Booking token (${s.tokenPercent}%)`, value: inr(s.token) }, { label: `Start advance (${s.startPercent}%)`, value: inr(s.startAdvance) }, { label: "Final balance", value: inr(s.remaining) }] },
        { type: "text", text: "Estimate from the service price list. To make the formal quotation, open the Quotations tab." }],
    };
  }

  const find = /^(?:find|search|dhundo|khoj)\s+(.{2,60})$/.exec(t);
  if (find) {
    const r = await globalSearch(find[1]);
    const items = [...r.leads.map((l) => ({ title: `${l.name} · ${l.ref}`, sub: l.service, tag: "lead" })), ...r.clients.map((c) => ({ title: c.name, sub: c.service, tag: "client" })), ...r.tasks.map((x) => ({ title: x.title, sub: x.due, tag: "task" }))];
    return { intent: "search", reply: `${items.length} match(es) for "${find[1]}".`, blocks: [{ type: "list", empty: "Nothing found.", items }] };
  }

  if (has(t, /follow.?up/, /\bfollow\b/, /yaad/)) {
    const o = await businessOverview(now);
    const prospects = (await listProspects().catch(() => [])).filter((p) => isProspectDue(p, today));
    return {
      intent: "followups", reply: `${o.followUpsToday.length} lead follow-up(s) and ${prospects.length} client(s) to approach today.`,
      blocks: [
        { type: "list", title: "Leads to follow up", empty: "No lead follow-ups due.", items: o.followUpsToday.map((l) => ({ title: `${l.name} · ${l.ref}`, sub: `${l.service} · due ${l.followUpAt}`, tag: l.statusLabel })) },
        { type: "list", title: "Clients to approach", empty: "Nobody due in the Clients list.", items: prospects.slice(0, 10).map((p) => ({ title: p.name, sub: p.area || p.service, tag: p.status })) },
      ],
    };
  }

  if (has(t, /payment/, /pending/, /balance/, /outstanding/, /baaki/, /paisa/)) {
    const o = await businessOverview(now);
    return {
      intent: "payments", reply: `${inr(o.totals.pendingPayments)} still to collect across ${o.pendingPaymentLeads.length} lead(s).`,
      blocks: [{ type: "stats", items: [{ label: "Received", value: inr(o.totals.revenue) }, { label: "To collect", value: inr(o.totals.pendingPayments) }] },
        { type: "list", title: "Balances", empty: "No outstanding balances.", items: o.pendingPaymentLeads.map((l) => ({ title: `${l.name} · ${l.ref}`, sub: `${l.service} · received ${inr(l.received)}`, tag: `${inr(l.balance)} due` })) }],
    };
  }

  if (has(t, /(haven.?t|not|nahi|no).{0,12}repl/, /\bunreplied\b/, /no response/)) {
    const prospects = (await listProspects().catch(() => [])).filter((p) => p.status === "contacted");
    const leads = (await getStore().list(500)).filter((b) => b.status === "contacted");
    return {
      intent: "noreply", reply: `${leads.length} lead(s) and ${prospects.length} client(s) were contacted but haven't been marked as replied.`,
      blocks: [
        { type: "list", title: "Leads (contacted, no progress yet)", empty: "None.", items: leads.slice(0, 15).map((b) => ({ title: `${b.name} · ${bookingRef(b.id)}`, sub: b.serviceTitle, tag: b.followUpAt ? `follow-up ${b.followUpAt}` : "no follow-up set" })) },
        { type: "list", title: "Clients (messaged, no reply logged)", empty: "None.", items: prospects.slice(0, 15).map((p) => ({ title: p.name, sub: p.nextAt ? `next ${p.nextAt}` : p.area || p.service, tag: `${p.sends.length} sent` })) },
      ],
    };
  }

  if (has(t, /active project/, /ongoing/, /project/, /client/) && !has(t, /find|search|dhundo|khoj/)) {
    const bookings = await getStore().list(500);
    const act = bookings.filter((b) => b.status === "booking_confirmed" || b.status === "project_started");
    return {
      intent: "active", reply: `${act.length} active client(s)/project(s).`,
      blocks: [{ type: "list", title: "Active", empty: "No confirmed or started projects yet.", items: act.map((b) => ({ title: `${b.name} · ${bookingRef(b.id)}`, sub: `${b.serviceTitle} · received ${inr(amountPaid(b))} of ${inr(b.quote.total)}`, tag: b.status === "project_started" ? "In progress" : "Confirmed" })) }],
    };
  }

  if (has(t, /focus/, /priorit/, /schedule/, /work today/, /aaj.*(kaam|kya)/, /\btoday\b/, /\baaj\b/)) {
    const o = await businessOverview(now);
    const tasks = [...o.tasks.overdueList, ...o.tasks.dueToday];
    const prospects = (await listProspects().catch(() => [])).filter((p) => isProspectDue(p, today)).length;
    return {
      intent: "focus", reply: "Today's focus, built from your real data (overdue first).",
      blocks: [
        { type: "list", title: "Overdue & due-today tasks", empty: "No tasks due.", items: tasks.map((x) => ({ title: x.title, sub: x.due ? `due ${x.due}` : "", tag: x.priority })) },
        { type: "list", title: "Follow-ups", empty: "No lead follow-ups due.", items: o.followUpsToday.map((l) => ({ title: `${l.name} · ${l.ref}`, sub: l.service, tag: l.statusLabel })) },
        { type: "stats", items: [{ label: "New enquiries", value: String(o.totals.newEnquiries) }, { label: "Clients to approach", value: String(prospects) }, { label: "To collect", value: inr(o.totals.pendingPayments) }] },
      ],
    };
  }

  if (has(t, /weekly/, /report/, /analy[sz]e/, /performance/, /overview/, /summary/, /business/)) {
    const bookings = await getStore().list(500);
    const o = await businessOverview(now);
    const s = computeStats(bookings, now);
    const week = s.daily.slice(-7);
    const wl = week.reduce((a, d) => a + d.leads, 0), wr = week.reduce((a, d) => a + d.revenue, 0);
    const best = [...s.byService].sort((a, b) => b.revenue - a.revenue || b.leads - a.leads)[0];
    const topSrc = [...s.bySource].sort((a, b) => b.leads - a.leads)[0];
    return {
      intent: "report", reply: `Last 7 days: ${wl} new lead(s), ${inr(wr)} received. Overall conversion ${o.totals.conversionRate}%.`,
      blocks: [
        { type: "stats", items: [{ label: "Leads (7 days)", value: String(wl) }, { label: "Received (7 days)", value: inr(wr) }, { label: "Total leads", value: String(o.totals.leads) }, { label: "Conversion", value: `${o.totals.conversionRate}%` }, { label: "To collect", value: inr(o.totals.pendingPayments) }, { label: "Open tasks", value: String(o.tasks.open) }] },
        { type: "text", text: [best && best.leads ? `Top service: ${best.title} (${best.leads} lead(s), ${inr(best.revenue)}).` : "", topSrc ? `Most leads come from: ${topSrc.source} (${topSrc.leads}).` : "", "Expenses and net profit are not tracked yet (Phase 3), so profit is not shown."].filter(Boolean).join(" ") },
      ],
    };
  }

  if (has(t, /task/, /to.?do/, /kaam/, /reminder/)) {
    const tasks = (await listTasks()).filter((x) => !x.done).slice(0, 15);
    return { intent: "tasks", reply: `${tasks.length} open task(s).`, blocks: [{ type: "list", title: "Open tasks", empty: "No open tasks. Add one in the Tasks tab.", items: tasks.map((x) => ({ title: x.title, sub: x.due ? `due ${x.due}` : "no due date", tag: x.priority })) }] };
  }

  if (has(t, /lead/, /enquir/, /inquir/, /new/)) {
    const bookings = (await getStore().list(500)).filter((b) => b.status === "new_lead").slice(0, 15);
    return { intent: "leads", reply: `${bookings.length} new lead(s) waiting.`, blocks: [{ type: "list", title: "New leads", empty: "No new leads right now.", items: bookings.map((b) => ({ title: `${b.name} · ${bookingRef(b.id)}`, sub: `${b.serviceTitle}${b.budget ? ` · budget ${inr(b.budget)}` : ""}`, tag: b.source || "direct" })) }] };
  }

  return {
    intent: "help", reply: "I can answer from your real data. Try one of these:",
    blocks: [{ type: "list", items: COMMAND_EXAMPLES.map((e) => ({ title: e })) }, { type: "text", text: "Free-form questions need an AI model key; until then I only run the commands above. In the Claude app (with the owner connector) you can ask anything." }],
  };
}
