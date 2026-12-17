# Business OS — audit and plan (2026-12-16)

Goal: grow the existing admin (`/admin`) into one business system that the owner and an AI (through MCP) both use, with the admin database as the single source of truth. Nothing is rebuilt: every phase adds to what exists.

## 1. Existing architecture

| Layer | What exists |
|---|---|
| Frontend | React 18 + TypeScript + Vite + Tailwind v4, wouter routes, TanStack Query. Light theme only (dark mode was removed on purpose). |
| Backend | Vercel serverless. **12 functions already = the Hobby limit**, so every new endpoint must be an *action* inside `api/admin/[action].ts` (already routed by action name / prefix). No new files under `api/` except `_lib`. |
| Database | Upstash Redis over REST (no SDK). Bookings `bk:<id>` + `bk:index` (sorted set), `bk:order:<id>`, `claim:*`; prospects `pr:prospects` (hash); visit log `visits` (sorted set); visitor intelligence `intel:*`; rate-limit counters. In-memory fallback only for local dev/tests. |
| Auth | Admin password + HMAC-signed HttpOnly cookie (`adminAuth.ts`), same-origin check on POSTs, login throttling. MCP: `MCP_OWNER_TOKEN` bearer **or** OAuth 2.1 + PKCE sign-in with the admin password (`mcpOauth.ts`). Changing the password revokes all of it. |
| MCP | `/mcp` (public tools) and `/mcp/owner` (OAuth). Hand-written JSON-RPC in `api/_lib/mcp.ts`; tools carry `owner` flag + annotations. |
| Tests | `node:test`, 172 passing; Redis replaced by `MemoryKv`/memory store. |

## 2. Feature inventory (today)

- **Leads** (bookings): create (site form, manual, MCP), status pipeline, follow-up date, notes, manual payment record, delete, resend email, stats, search/filters.
- **Clients tab** = *prospects* (people to approach): add/edit/import, ready replies, call script, convert to lead.
- **Visitors** (anonymous log) and **Intelligence** (scored visitor leads, erasure).
- **Quotations** and **Documents** (invoice, receipt, agreement, NDA…): PDF-style views and signed share links, **but saved only in the browser's localStorage**.
- **MCP tools (17):** get_about, list_services, get_service, list_projects, estimate_quote, send_enquiry · owner: dashboard_summary, list_leads, get_lead, create_lead, whatsapp_link, update_lead, record_payment, add_prospect, update_prospect, list_prospects, visitor_summary.
- Payments (Razorpay / Cashfree / UPI), booking emails, n8n WhatsApp digest.

## 3. Gaps against the Business OS brief

| Area | Status |
|---|---|
| Dashboard (expenses, net profit, active clients, projects, deadlines, recent activity) | partial — leads/revenue only |
| AI Command Center | missing |
| CRM: contact history, lifetime value, "Lost" status | partial (no history log, no LTV, no Lost) |
| Projects, milestones, files | missing |
| Tasks, reminders | missing |
| Calendar | missing |
| Quotations / documents on the server | **missing — browser-local (breaks "single source of truth")** |
| Invoices ↔ payments link, expenses, P&L | missing |
| Marketing / campaigns / ROI | missing (only lead *source* tag) |
| Knowledge base for the AI | missing |
| AI activity log, approvals | missing |
| File storage | missing (no object store; Vercel Blob would be the add-on) |

## 4. Proposed database changes (Redis, additive — nothing existing is touched)

One generic collection helper (`api/_lib/osStore.ts`): each collection is a hash `os:<name>` (id → JSON), with schema validation per collection in code.

`os:tasks`, `os:projects`, `os:events`, `os:expenses`, `os:campaigns`, `os:quotes`, `os:invoices`, `os:contacts` (communication history), `os:kb` (knowledge base), `os:approvals`; plus a capped list `os:activity` (newest first, 2,000 entries). Existing `bk:*`, `pr:*`, `visits`, `intel:*` stay as they are and are read through their current modules.

Why hashes: HGETALL on <1,000 small records is one round trip, fits Upstash free limits, and matches how prospects already work.

## 5. MCP improvement plan

- Keep all 17 tool names and schemas unchanged.
- Add a **permission level** to every tool: `read` | `write` | `approval`. `approval` tools (send message, record payment, delete, security) never run directly: they create an entry in `os:approvals`; the owner approves it in the admin; only then it executes. `record_payment` keeps `confirm: true` for backwards compatibility *and* will move to approvals in phase 5.
- Every write is appended to `os:activity` (who: admin / mcp-token / mcp-oauth, tool, args summary, result, time). Tool args are logged without secrets.
- New tools arrive with their phase: P1 `get_business_overview, global_search, create_task, update_task, list_tasks, complete_task, get_ai_activity_logs`; P2 projects/events/clients; P3 quotations/finance; P4 campaigns/analytics/knowledge base.

## 6. Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Audit · generic store · activity log · tasks · richer dashboard · AI Command Center (deterministic, real data) · 7 MCP tools | **done** |
| 2 | Lost status · contact history · LTV · projects + milestones · calendar · 10 MCP tools | **done** |
| 3 | Quotations/documents on the server (`os:quotes`, `os:docs`, one-time import from the browser) · expenses · payments view · P&L / financial report · Finance tab · 9 MCP tools | **done** |
| 4 | Campaigns with source-tag attribution and ROI · conversion + revenue analytics · knowledge base · `content` calendar type · 8 MCP tools | **done** |
| 5 | Approval queue (`os:approvals`; `record_payment` now only *requests*, owner approves in Admin → Approvals) · activity-log viewer with actor filter · pending-approval count on Overview · `list_pending_approvals` | **done** |

## 7. Decisions that need the owner

1. **AI Command Center brain.** Phase 1 is a rule-based command router over real data (no API key, no cost, never invents numbers). A free-form ChatGPT-style brain needs a paid LLM API key (Anthropic/OpenAI) stored in Vercel; the same tools would be exposed to it. Add later if wanted.
2. **Dark mode** was removed from the site on request; the brief asks for dark + light in the admin. Admin stays light-only unless confirmed.
3. **File attachments** need an object store (Vercel Blob). Not started.
4. **Sending WhatsApp**: there is no WhatsApp API sender today, so "send" stays a tap-to-send link.
