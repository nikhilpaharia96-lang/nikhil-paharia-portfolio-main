import crypto from "node:crypto";
import { bookingRef, isClosedStatus, istToday, STATUS_LABELS, type Booking } from "../../shared/booking.js";
import { isProspectDue } from "../../shared/prospects.js";
import { PRIORITY_RANK, isTaskDueToday, isTaskOverdue, sortTasks, validateTaskFields, type Task, type TaskInput } from "../../shared/tasks.js";
import { computeStats, amountPaid } from "./adminService.js";
import { BookingError } from "./bookingService.js";
import { getStore } from "./bookingStore.js";
import { getKv, type Kv } from "./intelKv.js";
import { listProspects } from "./prospects.js";

/**
 * Business OS core: a tiny collection store on the existing Upstash database (hash `os:<name>`, id → JSON), an append-only
 * activity log, tasks, and the read-models (overview, search) used by the dashboard, the AI Command Center and the MCP tools.
 * Existing keys (bk:*, pr:*, visits, intel:*) are never touched here — they are read through their own modules.
 */

const MAX_TASKS = 2000;
const ACTIVITY_KEY = "os:activity";
const ACTIVITY_MAX = 2000;

function kv(): Kv {
  const k = getKv();
  if (!k) throw new BookingError(503, "This feature needs the Upstash database.");
  return k;
}

// ── generic collection ──
export async function colList<T>(name: string): Promise<T[]> {
  const [raw] = await kv().exec([["HGETALL", `os:${name}`]]);
  const flat = (raw ?? []) as string[];
  const out: T[] = [];
  for (let i = 1; i < flat.length; i += 2) { try { out.push(JSON.parse(flat[i]) as T); } catch { /* skip a corrupt row */ } }
  return out;
}
export async function colGet<T>(name: string, id: string): Promise<T | null> {
  const [raw] = await kv().exec([["HGET", `os:${name}`, id]]);
  return raw ? (JSON.parse(raw as string) as T) : null;
}
export const colPut = (name: string, id: string, v: unknown) => kv().exec([["HSET", `os:${name}`, id, JSON.stringify(v)]]);
export const colDel = (name: string, id: string) => kv().exec([["HDEL", `os:${name}`, id]]);

// ── activity log ──
export type Actor = "admin" | "mcp" | "command";
export interface Activity { at: string; actor: Actor; action: string; summary: string; ok: boolean }

/** Never throws: a logging problem must not break the business action that triggered it. */
export async function logActivity(actor: Actor, action: string, summary: string, ok = true): Promise<void> {
  try {
    const k = getKv();
    if (!k) return;
    const rec: Activity = { at: new Date().toISOString(), actor, action, summary: summary.replace(/\s+/g, " ").slice(0, 240), ok };
    await k.exec([["LPUSH", ACTIVITY_KEY, JSON.stringify(rec)], ["LTRIM", ACTIVITY_KEY, 0, ACTIVITY_MAX - 1]]);
  } catch { /* ignore */ }
}
export async function listActivity(limit = 50): Promise<Activity[]> {
  const k = getKv();
  if (!k) return [];
  const [raw] = await k.exec([["LRANGE", ACTIVITY_KEY, 0, Math.min(Math.max(limit, 1), 200) - 1]]);
  return ((raw ?? []) as string[]).flatMap((r) => { try { return [JSON.parse(r) as Activity]; } catch { return []; } });
}

// ── tasks ──
export const listTasks = async (): Promise<Task[]> => sortTasks(await colList<Task>("tasks"));

export async function createTask(input: TaskInput, now = Date.now()): Promise<Task> {
  const v = validateTaskFields(input, true);
  if (v.ok === false) throw new BookingError(400, v.error);
  if ((await colList<Task>("tasks")).length >= MAX_TASKS) throw new BookingError(400, "Task limit reached — delete old tasks first.");
  const ts = new Date(now).toISOString();
  const t: Task = { id: crypto.randomUUID(), createdAt: ts, updatedAt: ts, title: "", notes: "", priority: "medium", category: "admin", due: "", done: false, ...v.value } as Task;
  await colPut("tasks", t.id, t);
  return t;
}
async function mustTask(id: unknown): Promise<Task> {
  const t = typeof id === "string" && id.length <= 64 ? await colGet<Task>("tasks", id) : null;
  if (!t) throw new BookingError(404, "Task not found.");
  return t;
}
export async function updateTask(id: unknown, input: TaskInput & { done?: unknown }, now = Date.now()): Promise<Task> {
  const t = await mustTask(id);
  const v = validateTaskFields(input, false);
  if (v.ok === false) throw new BookingError(400, v.error);
  Object.assign(t, v.value);
  if (input.done !== undefined) { t.done = input.done === true; t.doneAt = t.done ? new Date(now).toISOString() : undefined; }
  t.updatedAt = new Date(now).toISOString();
  await colPut("tasks", t.id, t);
  return t;
}
export const completeTask = (id: unknown, now = Date.now()) => updateTask(id, { done: true }, now);
export async function deleteTask(id: unknown): Promise<void> { const t = await mustTask(id); await colDel("tasks", t.id); }

// ── read-models ──
const leadRow = (b: Booking) => ({ ref: bookingRef(b.id), name: b.name, phone: `+91${b.phone}`, service: b.serviceTitle, status: b.status, statusLabel: STATUS_LABELS[b.status], followUpAt: b.followUpAt ?? "", budget: b.budget, received: amountPaid(b), balance: Math.max(0, b.quote.total - amountPaid(b)) });
const taskRow = (t: Task) => ({ id: t.id, title: t.title, priority: t.priority, category: t.category, due: t.due, leadRef: t.leadRef });

export async function businessOverview(now = Date.now()) {
  const today = istToday(now);
  const [bookings, prospects, tasks, activity, projects] = await Promise.all([
    getStore().list(500),
    listProspects().catch(() => []),
    colList<Task>("tasks").catch(() => [] as Task[]),
    listActivity(8),
    colList<Project>("projects").catch(() => [] as Project[]),
  ]);
  const month = await (await import("./osFinance.js")).monthFinance(now).catch(() => null);
  const pendingApprovals = await (await import("./osApprovals.js")).pendingCount().catch(() => 0);
  const activeProjects = projects.filter(isProjectActive);
  const horizon = istToday(now + 14 * 86_400_000);
  const stats = computeStats(bookings, now);
  const open = bookings.filter((b) => !isClosedStatus(b.status));
  const followUpsToday = open.filter((b) => b.followUpAt && b.followUpAt <= today).sort((a, b) => String(a.followUpAt).localeCompare(String(b.followUpAt)));
  const openTasks = sortTasks(tasks).filter((t) => !t.done);
  const weekEnd = istToday(now + 7 * 86_400_000);
  return {
    today,
    totals: {
      leads: stats.totalLeads, newEnquiries: stats.newInquiries, activeClients: bookings.filter((b) => b.status === "booking_confirmed" || b.status === "project_started").length,
      ongoingProjects: activeProjects.length, completed: bookings.filter((b) => b.status === "completed").length,
      revenue: stats.revenue, pendingPayments: stats.outstanding, conversionRate: stats.conversionRate,
      prospectsDue: prospects.filter((p) => isProspectDue(p, today)).length, prospects: prospects.length,
    },
    followUpsToday: followUpsToday.slice(0, 15).map(leadRow),
    tasks: {
      open: openTasks.length,
      overdue: openTasks.filter((t) => isTaskOverdue(t, today)).length,
      dueToday: openTasks.filter((t) => isTaskDueToday(t, today)).map(taskRow),
      overdueList: openTasks.filter((t) => isTaskOverdue(t, today)).slice(0, 10).map(taskRow),
      upcoming: openTasks.filter((t) => t.due > today && t.due <= weekEnd).slice(0, 10).map(taskRow),
    },
    deadlines: activeProjects.filter((p) => p.deadline && p.deadline <= horizon).sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 10).map((p) => ({ id: p.id, title: p.title, client: p.clientName, deadline: p.deadline, progress: projectProgress(p), late: p.deadline < today })),
    pendingPaymentLeads: open.filter((b) => b.quote.total - amountPaid(b) > 0 && b.status !== "new_lead" && b.status !== "contacted").slice(0, 10).map(leadRow),
    recentActivity: activity,
    // This month's recorded expenses and profit (recorded payments minus recorded expenses). null only if the finance read fails.
    pendingApprovals,
    expenses: month ? month.expenses : null, netProfit: month ? month.profit : null, monthRevenue: month ? month.revenue : null,
  };
}

export async function globalSearch(query: string, limit = 10) {
  const q = query.trim().toLowerCase().slice(0, 80);
  if (q.length < 2) throw new BookingError(400, "Search text must be at least 2 characters.");
  const has = (...f: (string | undefined)[]) => f.join(" ").toLowerCase().includes(q);
  const [bookings, prospects, tasks] = await Promise.all([getStore().list(500), listProspects().catch(() => []), colList<Task>("tasks").catch(() => [] as Task[])]);
  return {
    leads: bookings.filter((b) => has(b.name, b.email, b.phone, b.company, b.serviceTitle, bookingRef(b.id), b.notes, b.description)).slice(0, limit).map(leadRow),
    clients: prospects.filter((p) => has(p.name, p.phone, p.instagram, p.area, p.observation, p.notes)).slice(0, limit).map((p) => ({ id: p.id, name: p.name, status: p.status, service: p.service, phone: p.phone ? `+91${p.phone}` : "", instagram: p.instagram })),
    tasks: tasks.filter((t) => has(t.title, t.notes, t.leadRef)).sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]).slice(0, limit).map(taskRow),
  };
}

// ───────────── phase 2: contact history, client view (LTV), projects, events, calendar ─────────────
import {
  isProjectActive, projectProgress, validateContact, validateEventFields, validateMilestone, validateProjectFields,
  type CalEvent, type CalItem, type ContactEntry, type Project,
} from "../../shared/os2.js";
import type { BookingStore } from "./bookingStore.js";

export async function findBookingByRef(ref: unknown, store: BookingStore = getStore()): Promise<Booking> {
  const r = typeof ref === "string" ? ref.trim().toUpperCase() : "";
  if (!r) throw new BookingError(400, "ref is required (e.g. NP-1A2B3C4D).");
  const b = (await store.list(500)).find((x) => bookingRef(x.id) === r || x.id.toUpperCase() === r);
  if (!b) throw new BookingError(404, `No lead with ref ${r}.`);
  return b;
}

const MAX_CONTACTS = 5000;
export async function logContact(input: Record<string, unknown>, now = Date.now()): Promise<ContactEntry> {
  const v = validateContact(input);
  if (v.ok === false) throw new BookingError(400, v.error);
  await findBookingByRef(v.value.leadRef); // must be a real lead
  if ((await colList<ContactEntry>("contacts")).length >= MAX_CONTACTS) throw new BookingError(400, "Contact history is full.");
  const e: ContactEntry = { id: crypto.randomUUID(), at: new Date(now).toISOString(), ...v.value };
  await colPut("contacts", e.id, e);
  return e;
}
export async function listContacts(leadRef?: string): Promise<ContactEntry[]> {
  const ref = leadRef?.trim().toUpperCase();
  return (await colList<ContactEntry>("contacts")).filter((c) => !ref || c.leadRef === ref).sort((a, b) => b.at.localeCompare(a.at));
}

/** Lifetime value = everything actually received from this client (matched by phone) across all their bookings. */
export async function clientView(ref: unknown) {
  const lead = await findBookingByRef(ref);
  const all = (await getStore().list(500)).filter((b) => b.phone === lead.phone);
  const [contacts, projects] = await Promise.all([listContacts(), colList<Project>("projects")]);
  const refs = new Set(all.map((b) => bookingRef(b.id)));
  const received = all.reduce((s, b) => s + amountPaid(b), 0);
  return {
    client: { name: lead.name, phone: `+91${lead.phone}`, email: lead.email || undefined, company: lead.company || undefined },
    lifetimeValue: received, bookings: all.length, projectsDone: all.filter((b) => b.status === "completed").length,
    status: all.some((b) => b.status === "project_started" || b.status === "booking_confirmed") ? "active" : all.some((b) => b.status === "completed") ? "past client" : all.every((b) => b.status === "lost" || b.status === "cancelled") ? "lost" : "prospect",
    leads: all.map(leadRow),
    projects: projects.filter((p) => p.leadRef && refs.has(p.leadRef)).map((p) => ({ id: p.id, title: p.title, status: p.status, progress: projectProgress(p), deadline: p.deadline })),
    communications: contacts.filter((c) => refs.has(c.leadRef)).slice(0, 50),
  };
}

// projects
export const listProjects = async (): Promise<Project[]> =>
  (await colList<Project>("projects")).sort((a, b) => Number(isProjectActive(b)) - Number(isProjectActive(a)) || (a.deadline || "9999").localeCompare(b.deadline || "9999"));
async function mustProject(id: unknown): Promise<Project> {
  const p = typeof id === "string" && id.length <= 64 ? await colGet<Project>("projects", id) : null;
  if (!p) throw new BookingError(404, "Project not found.");
  return p;
}
export const getProject = mustProject;
export async function createProject(input: Record<string, unknown>, now = Date.now()): Promise<Project> {
  const v = validateProjectFields(input, true);
  if (v.ok === false) throw new BookingError(400, v.error);
  if (v.value.leadRef) { const l = await findBookingByRef(v.value.leadRef); v.value.clientName ||= l.name; v.value.budget ??= l.quote.total; }
  const ts = new Date(now).toISOString();
  const p: Project = { id: crypto.randomUUID(), createdAt: ts, updatedAt: ts, title: "", clientName: "", budget: 0, deadline: "", status: "planning", milestones: [], notes: "", ...v.value } as Project;
  await colPut("projects", p.id, p);
  return p;
}
export async function updateProject(id: unknown, input: Record<string, unknown>, now = Date.now()): Promise<Project> {
  const p = await mustProject(id);
  const v = validateProjectFields(input, false);
  if (v.ok === false) throw new BookingError(400, v.error);
  Object.assign(p, v.value);
  if (typeof input.addMilestone === "object" && input.addMilestone) {
    const m = validateMilestone(input.addMilestone as Record<string, unknown>);
    if (m.ok === false) throw new BookingError(400, m.error);
    if (p.milestones.length >= 30) throw new BookingError(400, "Up to 30 milestones per project.");
    p.milestones.push({ id: crypto.randomUUID().slice(0, 8), done: false, ...m.value });
  }
  if (typeof input.toggleMilestone === "string") {
    const m = p.milestones.find((x) => x.id === input.toggleMilestone);
    if (!m) throw new BookingError(404, "Milestone not found.");
    m.done = !m.done;
  }
  if (typeof input.removeMilestone === "string") p.milestones = p.milestones.filter((x) => x.id !== input.removeMilestone);
  p.updatedAt = new Date(now).toISOString();
  await colPut("projects", p.id, p);
  return p;
}
export async function deleteProject(id: unknown): Promise<void> { const p = await mustProject(id); await colDel("projects", p.id); }

// events + unified calendar
export const listEvents = async (): Promise<CalEvent[]> => (await colList<CalEvent>("events")).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
export async function createEvent(input: Record<string, unknown>, now = Date.now()): Promise<CalEvent> {
  const v = validateEventFields(input, true);
  if (v.ok === false) throw new BookingError(400, v.error);
  if ((await colList<CalEvent>("events")).length >= 3000) throw new BookingError(400, "Too many events — delete old ones.");
  if (v.value.leadRef) await findBookingByRef(v.value.leadRef);
  const e: CalEvent = { id: crypto.randomUUID(), createdAt: new Date(now).toISOString(), time: "", type: "meeting", notes: "", ...v.value } as CalEvent;
  await colPut("events", e.id, e);
  return e;
}
export async function updateEvent(id: unknown, input: Record<string, unknown>): Promise<CalEvent> {
  const e = typeof id === "string" && id.length <= 64 ? await colGet<CalEvent>("events", id) : null;
  if (!e) throw new BookingError(404, "Event not found.");
  const v = validateEventFields(input, false);
  if (v.ok === false) throw new BookingError(400, v.error);
  Object.assign(e, v.value);
  await colPut("events", e.id, e);
  return e;
}
export async function deleteEvent(id: unknown): Promise<void> {
  if (typeof id !== "string" || !(await colGet("events", id))) throw new BookingError(404, "Event not found.");
  await colDel("events", id);
}

/** Everything with a date between from and to (inclusive, YYYY-MM-DD): events, project deadlines/milestones, tasks, lead and client follow-ups. */
export async function calendarItems(from: string, to: string): Promise<CalItem[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new BookingError(400, "from/to must be YYYY-MM-DD, from ≤ to.");
  if (Date.parse(to) - Date.parse(from) > 100 * 86_400_000) throw new BookingError(400, "Range too long (max 100 days).");
  const inR = (d: string) => !!d && d >= from && d <= to;
  const [events, projects, tasks, bookings, prospects] = await Promise.all([
    listEvents(), listProjects(), colList<Task>("tasks"), getStore().list(500), listProspects().catch(() => []),
  ]);
  const out: CalItem[] = [];
  for (const e of events) if (inR(e.date)) out.push({ date: e.date, time: e.time, kind: "event", title: e.title, sub: `${e.type}${e.notes ? ` · ${e.notes}` : ""}`, ref: e.leadRef, id: e.id });
  for (const p of projects) {
    if (!isProjectActive(p)) continue;
    if (inR(p.deadline)) out.push({ date: p.deadline, time: "", kind: "deadline", title: `Deadline: ${p.title}`, sub: p.clientName, id: p.id });
    for (const m of p.milestones) if (!m.done && inR(m.due)) out.push({ date: m.due, time: "", kind: "milestone", title: `${p.title}: ${m.title}`, sub: m.amount ? `payment ₹${m.amount.toLocaleString("en-IN")}` : "milestone", id: p.id });
  }
  for (const t of tasks) if (!t.done && inR(t.due)) out.push({ date: t.due, time: "", kind: "task", title: t.title, sub: `${t.priority} · ${t.category}`, id: t.id });
  for (const b of bookings) if (!isClosedStatus(b.status) && b.followUpAt && inR(b.followUpAt)) out.push({ date: b.followUpAt, time: "", kind: "followup", title: `Follow up: ${b.name}`, sub: b.serviceTitle, ref: bookingRef(b.id) });
  for (const p of prospects) if (p.status === "contacted" && inR(p.nextAt)) out.push({ date: p.nextAt, time: "", kind: "prospect", title: `Message again: ${p.name}`, sub: p.area || p.service, id: p.id });
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}
