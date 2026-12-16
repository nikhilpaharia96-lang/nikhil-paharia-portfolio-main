/** Tasks (Business OS). Pure types + validation shared by the admin UI, the API and the MCP tools. */
export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const TASK_CATEGORIES = ["client", "project", "marketing", "finance", "admin", "personal"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export interface Task {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  category: TaskCategory;
  /** IST date YYYY-MM-DD, or "" */
  due: string;
  done: boolean;
  doneAt?: string;
  /** Optional links: a lead ref (NP-XXXXXXXX) and/or a project id (phase 2) */
  leadRef?: string;
  projectId?: string;
}

export const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
export const isTaskOverdue = (t: Task, today: string) => !t.done && !!t.due && t.due < today;
export const isTaskDueToday = (t: Task, today: string) => !t.done && t.due === today;

/** Open tasks first: overdue, then by due date, then priority. */
export function sortTasks(list: Task[]): Task[] {
  return [...list].sort((a, b) =>
    Number(a.done) - Number(b.done) ||
    (a.due || "9999").localeCompare(b.due || "9999") ||
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    b.createdAt.localeCompare(a.createdAt));
}

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface TaskInput { title?: unknown; notes?: unknown; priority?: unknown; category?: unknown; due?: unknown; leadRef?: unknown; projectId?: unknown }

/** Validates the fields present in `input`; returns the cleaned partial or an error message. */
export function validateTaskFields(input: TaskInput, requireTitle: boolean): { ok: true; value: Partial<Task> } | { ok: false; error: string } {
  const v: Partial<Task> = {};
  if (input.title !== undefined || requireTitle) {
    const title = clean(input.title, 140).replace(/\s+/g, " ");
    if (title.length < 2) return { ok: false, error: "Task title is required (at least 2 characters)." };
    v.title = title;
  }
  if (input.notes !== undefined) v.notes = clean(input.notes, 2000);
  if (input.priority !== undefined) {
    if (!TASK_PRIORITIES.includes(input.priority as TaskPriority)) return { ok: false, error: `Priority must be one of: ${TASK_PRIORITIES.join(", ")}.` };
    v.priority = input.priority as TaskPriority;
  }
  if (input.category !== undefined) {
    if (!TASK_CATEGORIES.includes(input.category as TaskCategory)) return { ok: false, error: `Category must be one of: ${TASK_CATEGORIES.join(", ")}.` };
    v.category = input.category as TaskCategory;
  }
  if (input.due !== undefined) {
    const d = clean(input.due, 10);
    if (d && (!DATE_RE.test(d) || Number.isNaN(Date.parse(d)))) return { ok: false, error: "Due date must be YYYY-MM-DD (or empty)." };
    v.due = d;
  }
  if (input.leadRef !== undefined) {
    const r = clean(input.leadRef, 20).toUpperCase();
    if (r && !/^NP-[0-9A-Z]{4,12}$/.test(r)) return { ok: false, error: "leadRef looks like NP-1A2B3C4D." };
    v.leadRef = r || undefined;
  }
  if (input.projectId !== undefined) v.projectId = clean(input.projectId, 64) || undefined;
  return { ok: true, value: v };
}
