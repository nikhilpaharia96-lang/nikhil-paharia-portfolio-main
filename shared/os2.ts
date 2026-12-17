/** Business OS phase 2: contact history, projects (+ milestones) and calendar events. Pure types + validation. */
const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const okDate = (d: string) => DATE_RE.test(d) && !Number.isNaN(Date.parse(d));
const REF_RE = /^NP-[0-9A-Z]{4,12}$/;
type R<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/* ── contact history ── */
export const CONTACT_CHANNELS = ["whatsapp", "call", "email", "meeting", "instagram", "other"] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];
export interface ContactEntry { id: string; at: string; leadRef: string; channel: ContactChannel; direction: "out" | "in"; summary: string }

export function validateContact(i: Record<string, unknown>): R<Pick<ContactEntry, "leadRef" | "channel" | "direction" | "summary">> {
  const leadRef = clean(i.leadRef, 20).toUpperCase();
  if (!REF_RE.test(leadRef)) return fail("leadRef looks like NP-1A2B3C4D.");
  const channel = (i.channel ?? "other") as ContactChannel;
  if (!CONTACT_CHANNELS.includes(channel)) return fail(`Channel must be one of: ${CONTACT_CHANNELS.join(", ")}.`);
  const direction = i.direction === "in" ? "in" : "out";
  const summary = clean(i.summary, 1000);
  if (summary.length < 2) return fail("Write what was said or done (at least 2 characters).");
  return { ok: true, value: { leadRef, channel, direction, summary } };
}

/* ── projects ── */
export const PROJECT_STATUSES = ["planning", "in_progress", "review", "delivered", "on_hold", "cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = { planning: "Planning", in_progress: "In progress", review: "In review", delivered: "Delivered", on_hold: "On hold", cancelled: "Cancelled" };
export interface Milestone { id: string; title: string; due: string; done: boolean; amount: number }
export interface Project {
  id: string; createdAt: string; updatedAt: string; title: string; clientName: string; leadRef?: string;
  budget: number; deadline: string; status: ProjectStatus; milestones: Milestone[]; notes: string;
}
/** 0–100. Delivered = 100; otherwise the share of milestones done (0 when there are none). */
export const projectProgress = (p: Pick<Project, "status" | "milestones">): number =>
  p.status === "delivered" ? 100 : p.milestones.length ? Math.round((p.milestones.filter((m) => m.done).length / p.milestones.length) * 100) : 0;
export const isProjectActive = (p: Pick<Project, "status">) => p.status === "planning" || p.status === "in_progress" || p.status === "review";

export function validateProjectFields(i: Record<string, unknown>, requireTitle: boolean): R<Partial<Project>> {
  const v: Partial<Project> = {};
  if (i.title !== undefined || requireTitle) {
    const t = clean(i.title, 120).replace(/\s+/g, " ");
    if (t.length < 2) return fail("Project title is required.");
    v.title = t;
  }
  if (i.clientName !== undefined) v.clientName = clean(i.clientName, 100);
  if (i.leadRef !== undefined) { const r = clean(i.leadRef, 20).toUpperCase(); if (r && !REF_RE.test(r)) return fail("leadRef looks like NP-1A2B3C4D."); v.leadRef = r || undefined; }
  if (i.budget !== undefined && i.budget !== "") { const b = Number(i.budget); if (!Number.isInteger(b) || b < 0 || b > 5_000_000) return fail("Budget must be whole rupees (0–50,00,000)."); v.budget = b; }
  if (i.budget === "") v.budget = 0;
  if (i.deadline !== undefined) { const d = clean(i.deadline, 10); if (d && !okDate(d)) return fail("Deadline must be YYYY-MM-DD (or empty)."); v.deadline = d; }
  if (i.status !== undefined) { if (!PROJECT_STATUSES.includes(i.status as ProjectStatus)) return fail(`Status must be one of: ${PROJECT_STATUSES.join(", ")}.`); v.status = i.status as ProjectStatus; }
  if (i.notes !== undefined) v.notes = clean(i.notes, 4000);
  return { ok: true, value: v };
}
export function validateMilestone(i: Record<string, unknown>): R<Omit<Milestone, "id" | "done">> {
  const title = clean(i.title, 120).replace(/\s+/g, " ");
  if (title.length < 2) return fail("Milestone title is required.");
  const due = clean(i.due, 10);
  if (due && !okDate(due)) return fail("Milestone due date must be YYYY-MM-DD (or empty).");
  const amount = i.amount === undefined || i.amount === "" ? 0 : Number(i.amount);
  if (!Number.isInteger(amount) || amount < 0 || amount > 5_000_000) return fail("Milestone amount must be whole rupees.");
  return { ok: true, value: { title, due, amount } };
}

/* ── calendar events ── */
export const EVENT_TYPES = ["meeting", "deadline", "payment", "followup", "reminder", "content", "other"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export interface CalEvent { id: string; createdAt: string; title: string; date: string; time: string; type: EventType; notes: string; leadRef?: string }
export function validateEventFields(i: Record<string, unknown>, requireAll: boolean): R<Partial<CalEvent>> {
  const v: Partial<CalEvent> = {};
  if (i.title !== undefined || requireAll) { const t = clean(i.title, 140).replace(/\s+/g, " "); if (t.length < 2) return fail("Event title is required."); v.title = t; }
  if (i.date !== undefined || requireAll) { const d = clean(i.date, 10); if (!okDate(d)) return fail("Event date must be YYYY-MM-DD."); v.date = d; }
  if (i.time !== undefined) { const t = clean(i.time, 5); if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return fail("Time must be HH:MM (24-hour) or empty."); v.time = t; }
  if (i.type !== undefined) { if (!EVENT_TYPES.includes(i.type as EventType)) return fail(`Type must be one of: ${EVENT_TYPES.join(", ")}.`); v.type = i.type as EventType; }
  if (i.notes !== undefined) v.notes = clean(i.notes, 1000);
  if (i.leadRef !== undefined) { const r = clean(i.leadRef, 20).toUpperCase(); if (r && !REF_RE.test(r)) return fail("leadRef looks like NP-1A2B3C4D."); v.leadRef = r || undefined; }
  return { ok: true, value: v };
}

/** One row of the unified calendar (events + everything that has a date). */
export interface CalItem { date: string; time: string; kind: "event" | "deadline" | "milestone" | "task" | "followup" | "prospect"; title: string; sub: string; ref?: string; id?: string }
