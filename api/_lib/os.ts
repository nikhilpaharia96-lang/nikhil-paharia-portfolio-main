import crypto from "node:crypto";
import { bookingRef, istToday, STATUS_LABELS, type Booking } from "../../shared/booking.js";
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
  const [bookings, prospects, tasks, activity] = await Promise.all([
    getStore().list(500),
    listProspects().catch(() => []),
    colList<Task>("tasks").catch(() => [] as Task[]),
    listActivity(8),
  ]);
  const stats = computeStats(bookings, now);
  const open = bookings.filter((b) => b.status !== "completed" && b.status !== "cancelled");
  const followUpsToday = open.filter((b) => b.followUpAt && b.followUpAt <= today).sort((a, b) => String(a.followUpAt).localeCompare(String(b.followUpAt)));
  const openTasks = sortTasks(tasks).filter((t) => !t.done);
  const weekEnd = istToday(now + 7 * 86_400_000);
  return {
    today,
    totals: {
      leads: stats.totalLeads, newEnquiries: stats.newInquiries, activeClients: bookings.filter((b) => b.status === "booking_confirmed" || b.status === "project_started").length,
      ongoingProjects: bookings.filter((b) => b.status === "project_started").length, completed: bookings.filter((b) => b.status === "completed").length,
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
    pendingPaymentLeads: open.filter((b) => b.quote.total - amountPaid(b) > 0 && b.status !== "new_lead" && b.status !== "contacted").slice(0, 10).map(leadRow),
    recentActivity: activity,
    // Not tracked yet (phase 3): expenses, net profit. Reported as null so nothing is invented.
    expenses: null, netProfit: null,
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
