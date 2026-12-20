# Nikhil Paharia — Portfolio & Booking Site

A cinematic, mobile-first portfolio for a freelance web developer, video editor and digital marketer
in Guwahati, Assam — with a built-in service-booking flow (quotation → online token payment → email /
WhatsApp confirmation) and a private admin dashboard.

**Stack:** React 18 · TypeScript · Vite · Tailwind CSS v4 · Framer Motion · wouter · Vercel serverless functions
(`/api`) · Upstash Redis (leads/bookings) · Razorpay / Cashfree / UPI.

## Requirements

- Node.js 20 or newer (CI tests 20 and 22)
- npm 9+

## Getting started

```bash
npm ci            # install exactly what package-lock.json says
npm run dev       # http://localhost:5173 (front-end only)
```

To also run the `/api` routes locally, copy `.env.example` to `.env`, fill in the values you need, and use
`vercel dev` instead of `npm run dev`. Every variable is explained in `.env.example`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Production build into `dist/`, then pre-renders per-page SEO tags and `sitemap.xml` (`scripts/seo-pages.mjs`) |
| `npm run serve` | Preview the production build locally |
| `npm run typecheck` | Type-check the website (`src/`, `shared/`) |
| `npm run typecheck:api` | Type-check the serverless API (`api/`) |
| `npm test` | Run the API / booking / quotation test-suite (`tests/`) |

GitHub Actions (`.github/workflows/ci.yml`) runs type-checks, tests and a build on every push and pull request.

## Project structure

```
├── index.html            # Entry HTML: meta/OG tags, JSON-LD, fonts, theme bootstrap
├── src/
│   ├── main.tsx          # React root
│   ├── App.tsx           # Routes + home page; below-the-fold sections and other routes are lazy-loaded
│   ├── components/       # One component per section (Hero, AboutBooks, Projects, Services, ...)
│   │   ├── ui/           # Small shadcn/ui-based primitives that are actually used
│   │   ├── testimonials/ video-showcase/ service-detail/ admin/
│   ├── pages/            # Route pages: ServiceDetail, Guwahati, Support (/payment), BookingReturn, Admin, 404
│   ├── constants/        # Services, testimonials and video-showcase content
│   ├── hooks/ lib/       # Shared hooks and helpers (SEO, analytics, booking client, PDF quotation, ...)
│   └── assets/           # Images (WebP), logos, background video
├── api/                  # Vercel serverless functions (booking, payments, webhooks, admin, visitor alerts)
│   └── _lib/             # Shared server code (auth, rate limiting, email, WhatsApp, PDF, Redis store)
├── shared/               # Pricing / quotation rules used by BOTH the browser and the API
├── tests/                # node:test suites for the API and shared logic
├── scripts/              # Build-time and ops scripts (SEO pre-render, WhatsApp check, ...)
├── tools/                # Optional lead-generation helpers (see tools/leadgen/README.md)
├── docs/                 # Setup guides (booking system, WhatsApp) and past upgrade notes
└── public/               # Static files: favicons, robots.txt, og-image.jpg, audio, PDF portfolio
```

## Notable implementation details

- **Performance:** images are WebP; routes and far-below-the-fold sections load on demand (and are prefetched when
  the browser is idle); React and Framer Motion are split into their own cacheable chunks; the 4 MB background
  music is only downloaded on the visitor's first interaction; static assets get long-lived cache headers in
  `vercel.json`.
- **SEO:** `index.html` carries site-wide meta + JSON-LD. At build time `scripts/seo-pages.mjs` writes a copy of
  the page for every service page and `/guwahati` with its own title, description and canonical URL (read from
  `src/constants/serviceDetails.ts` and `src/pages/Guwahati.tsx`), so link previews and non-JavaScript crawlers see
  the right tags. `usePageSeo` keeps them correct while navigating. The 404 page is `noindex`.
- **Smooth scrolling:** intentionally off — the site uses native browser scrolling. `src/lib/smoothScroll.ts` is a
  tiny stub kept so existing components fall back to native scrolling.
- **Accessibility & motion:** `useReducedFx` and `prefers-reduced-motion` rules scale back decorative animation.
- **Security:** admin login is disabled until `ADMIN_PASSWORD` (≥ 12 chars) and `ADMIN_SESSION_SECRET` (≥ 32 chars)
  are set; sessions are HMAC-signed HttpOnly cookies; payment webhooks verify signatures; security headers are set
  in `vercel.json`. Never commit real keys — `.env*` files are git-ignored.

## MCP server (connect any AI to the site)

`POST https://<your-domain>/mcp` speaks the Model Context Protocol (Streamable HTTP). It runs inside the existing
admin function (`api/admin/[action].ts`, action `mcp`) so the project stays within Vercel Hobby's 12-function limit.

- **Public tools** (no login): `get_about`, `list_services`, `get_service`, `list_projects`, `estimate_quote`, `send_enquiry`
  (creates a real lead, rate-limited, source `mcp`).
- **Owner tools** (header `Authorization: Bearer <MCP_OWNER_TOKEN>`): `dashboard_summary`, `list_leads`, `get_lead`,
  `create_lead` (add a lead by hand), `update_lead` (status / follow-up / note), `whatsapp_link` (turns an AI-written message into a tap-to-send wa.me link — nothing is auto-sent), `record_payment` (needs `confirm: true`), `visitor_summary`. Leads can't be deleted via MCP.
- Extras: `list_files` (metadata of admin attachments; contents are never exposed to the AI). Optional `ANTHROPIC_API_KEY` turns the AI Command Center into a free-form assistant that can only call read tools. Admin has a light/dark toggle.
- Documents (all 13 types — invoice, receipt, proposal, brief, change request, AMC, agreement, NDA, handover, privacy/terms/refund pages, contact page): `list_documents`, `get_document`, `create_document`, `update_document` (strictly validated; numbers are assigned automatically), `document_client_link` (private online view + QR link), `invoice_reminder` (message + tap-to-send WhatsApp link). Also `update_expense`, and `update_quotation` can replace pricing rows. Nothing is ever sent, deleted or approved from MCP.
- Business OS (phase 5): `record_payment` no longer records anything — it creates an approval request; only the owner's click in Admin → Approvals records it (an MCP token can't approve). `list_pending_approvals` shows the queue.
- Business OS (phase 4): `create_campaign`, `update_campaign`, `get_campaign_report` (ROI only for leads whose source contains the campaign's source tag), `get_conversion_report`, `get_revenue_analytics`, `search_knowledge_base`, `add_knowledge`, `get_business_settings`.
- Business OS (phase 3, finance): `list_quotations`, `get_quotation`, `create_quotation` (draft only, real starting price), `update_quotation`, `generate_quotation_pdf` (share link; the PDF is made in Admin → Quotations), `record_expense`, `get_financial_report`, `get_profit_loss`, `list_payments`. Revenue is only payments really recorded; nothing here marks a payment as received.
- Business OS (phase 1): `get_business_overview`, `global_search`, `list_tasks`, `create_task`, `update_task`, `complete_task`, `get_ai_activity_logs`. Every tool's `_meta.permission` is `read`, `write` or `approval`; owner writes are recorded in the activity log. Plan: `docs/BUSINESS_OS_PLAN.md`.
- Business OS (phase 2): `get_client_details` (lifetime value), `log_contact`, `list_client_communications`, `create_project`, `update_project` (milestones), `list_client_projects`, `get_project_details`, `create_event`, `update_event`, `list_events` (unified calendar). `list_projects` stays the public portfolio list.
- Set `MCP_OWNER_TOKEN` (≥ 32 chars) in Vercel → redeploy. Without it the owner tools stay off.
- Claude Code: `claude mcp add --transport http nikhil https://<your-domain>/mcp` (add `--header "Authorization: Bearer <token>"` for owner tools).
- **Claude app / ChatGPT (owner tools, no token header needed):** add a custom connector with `https://<your-domain>/mcp/owner`.
  It opens a sign-in page — enter the admin password once. This is OAuth 2.1 + PKCE (`api/_lib/mcpOauth.ts`, stateless signed tokens,
  access 1 h / refresh 30 days; changing `ADMIN_PASSWORD` revokes all of them). For public tools only, use `/mcp`.

## Deployment

Deploy on Vercel: the build output (`dist/`) is served statically and the `api/` folder becomes serverless
functions. Add the environment variables from `.env.example` in *Project → Settings → Environment Variables*.
See `docs/BOOKING_SYSTEM.md` and `docs/WHATSAPP_SETUP.md` for the booking and WhatsApp set-up.
