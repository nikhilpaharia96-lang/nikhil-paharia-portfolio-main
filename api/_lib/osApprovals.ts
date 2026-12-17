import crypto from "node:crypto";
import { bookingRef } from "../../shared/booking.js";
import { recordManualPayment } from "./adminService.js";
import { BookingError } from "./bookingService.js";
import { getStore } from "./bookingStore.js";
import { colGet, colList, colPut, logActivity } from "./os.js";

/**
 * Approval queue. The AI can only *request* a sensitive action; it runs only when the owner approves it in the admin
 * (password session). Nothing in here is reachable with an MCP token, so an AI can never approve its own request.
 */
export type ApprovalKind = "payment";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "failed";
export interface Approval {
  id: string; createdAt: string; kind: ApprovalKind; requestedBy: "mcp" | "command" | "admin"; summary: string;
  payload: { ref: string; milestone: "advance" | "final"; amount?: number; note?: string };
  status: ApprovalStatus; decidedAt?: string; result?: string;
}
const MAX_PENDING = 50;

export const listApprovals = async (status?: ApprovalStatus): Promise<Approval[]> =>
  (await colList<Approval>("approvals")).filter((a) => !status || a.status === status).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
export const pendingCount = async () => (await listApprovals("pending")).length;

export async function requestPayment(by: Approval["requestedBy"], input: { ref: string; milestone: unknown; amount?: unknown; note?: unknown }, now = Date.now()): Promise<Approval> {
  if (input.milestone !== "advance" && input.milestone !== "final") throw new BookingError(400, "Milestone must be 'advance' or 'final'.");
  const ref = input.ref.toUpperCase();
  const b = (await getStore().list(500)).find((x) => bookingRef(x.id) === ref);
  if (!b) throw new BookingError(404, `No lead with ref ${ref}.`);
  if (b.paymentStatus !== "paid") throw new BookingError(409, "The booking token hasn't been paid yet.");
  if (b.payments.some((p) => p.milestone === input.milestone)) throw new BookingError(409, "That payment is already recorded.");
  const amount = input.amount === undefined || input.amount === "" ? undefined : Number(input.amount);
  if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) throw new BookingError(400, "Amount must be more than ₹0.");
  const all = await listApprovals();
  const dup = all.find((a) => a.status === "pending" && a.payload.ref === ref && a.payload.milestone === input.milestone);
  if (dup) return dup;
  if (all.filter((a) => a.status === "pending").length >= MAX_PENDING) throw new BookingError(429, "Too many pending approvals — review the queue first.");
  const a: Approval = {
    id: crypto.randomUUID(), createdAt: new Date(now).toISOString(), kind: "payment", requestedBy: by,
    summary: `Record ${input.milestone} payment${amount ? ` of ₹${Math.round(amount).toLocaleString("en-IN")}` : " (scheduled amount)"} for ${b.name} (${ref})`,
    payload: { ref, milestone: input.milestone, ...(amount ? { amount: Math.round(amount) } : {}), ...(typeof input.note === "string" && input.note.trim() ? { note: input.note.trim().slice(0, 300) } : {}) },
    status: "pending",
  };
  await colPut("approvals", a.id, a);
  await logActivity(by, "approval.request", a.summary);
  return a;
}

export async function decide(id: unknown, approve: boolean, now = Date.now()): Promise<Approval> {
  const a = typeof id === "string" && id.length <= 64 ? await colGet<Approval>("approvals", id) : null;
  if (!a) throw new BookingError(404, "Approval not found.");
  if (a.status !== "pending") throw new BookingError(409, `Already ${a.status}.`);
  a.decidedAt = new Date(now).toISOString();
  if (!approve) { a.status = "rejected"; await colPut("approvals", a.id, a); await logActivity("admin", "approval.reject", a.summary); return a; }
  // Claim before executing so a double click can never record the payment twice.
  a.status = "approved"; await colPut("approvals", a.id, a);
  try {
    const target = (await getStore().list(500)).find((x) => bookingRef(x.id) === a.payload.ref);
    if (!target) throw new BookingError(404, "Lead no longer exists.");
    await recordManualPayment(getStore(), target.id, { milestone: a.payload.milestone, amount: a.payload.amount, note: a.payload.note });
    a.result = "Payment recorded.";
    await logActivity("admin", "approval.approve", a.summary);
  } catch (e) {
    a.status = "failed"; a.result = e instanceof Error ? e.message : "Failed";
    await logActivity("admin", "approval.approve", `${a.summary} — failed: ${a.result}`, false);
  }
  await colPut("approvals", a.id, a);
  return a;
}
