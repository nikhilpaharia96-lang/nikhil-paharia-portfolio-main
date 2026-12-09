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

## Deployment

Deploy on Vercel: the build output (`dist/`) is served statically and the `api/` folder becomes serverless
functions. Add the environment variables from `.env.example` in *Project → Settings → Environment Variables*.
See `docs/BOOKING_SYSTEM.md` and `docs/WHATSAPP_SETUP.md` for the booking and WhatsApp set-up.
