// Runs after `vite build` (see the "build" script in package.json).
//
// The site is a single-page app, so every URL is served the same index.html. Search engines that run
// JavaScript pick up the per-page title/canonical that usePageSeo() sets, but crawlers that do not
// (WhatsApp, Facebook, Telegram, many SEO tools) only see the raw HTML. This script writes a copy of
// the built index.html for each public page with that page's own <title>, description, canonical URL
// and social tags already filled in, and regenerates sitemap.xml with today's date.
//
// Page titles/descriptions are read from the same source files the app uses
// (src/constants/serviceDetails.ts and src/pages/Guwahati.tsx), so there is nothing to keep in sync.
import { mkdir, readFile, writeFile } from "node:fs/promises";

const DIR = "dist"; // vite build output folder
const ORIGIN = "https://www.nikhilpaharia.online";

const [serviceSrc, guwahatiSrc, baseHtml] = await Promise.all([
  readFile("src/constants/serviceDetails.ts", "utf8"),
  readFile("src/pages/Guwahati.tsx", "utf8"),
  readFile(`${DIR}/index.html`, "utf8"),
]);

// Collect { path, title, description } for every public page except the home page.
const pages = [];

const serviceRx = /slug:\s*"([^"]+)"[\s\S]*?seoTitle:\s*"([^"]+)",\s*seoDescription:\s*"([^"]+)"/g;
for (const [, slug, title, description] of serviceSrc.matchAll(serviceRx)) {
  pages.push({ path: `/services/${slug}`, title, description });
}
if (pages.length === 0) throw new Error("No service pages found in src/constants/serviceDetails.ts");

const gTitle = guwahatiSrc.match(/const TITLE\s*=\s*"([^"]+)"/)?.[1];
const gDesc = guwahatiSrc.match(/const DESC\s*=\s*\n?\s*"([^"]+)"/)?.[1];
if (!gTitle || !gDesc) throw new Error("Could not read TITLE / DESC from src/pages/Guwahati.tsx");
pages.push({ path: "/guwahati", title: gTitle, description: gDesc });

const esc = (v) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function render({ path, title, description }) {
  let html = baseHtml;
  const url = `${ORIGIN}${path}`;
  const swap = (pattern, value) => {
    if (!pattern.test(html)) throw new Error(`Tag not found in dist/index.html: ${pattern}`);
    html = html.replace(pattern, (_, start, end) => start + value + end);
  };
  swap(/(<title>)[\s\S]*?(<\/title>)/, esc(title));
  swap(/(<link\s+rel="canonical"\s+href=")[^"]*(")/, url);
  swap(/(<meta\s+property="og:url"\s+content=")[^"]*(")/, url);
  swap(/(<meta\s+property="og:title"\s+content=")[^"]*(")/, esc(title));
  swap(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/, esc(title));
  swap(/(<meta\s+name="description"\s+content=")[^"]*(")/, esc(description));
  swap(/(<meta\s+property="og:description"\s+content=")[^"]*(")/, esc(description));
  swap(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/, esc(description));
  return html;
}

for (const page of pages) {
  await mkdir(`${DIR}${page.path}`, { recursive: true });
  await writeFile(`${DIR}${page.path}/index.html`, render(page));
  console.log("Prerendered meta:", page.path);
}

// sitemap.xml with the build date as <lastmod>
const today = new Date().toISOString().slice(0, 10);
const urls = ["/", ...pages.map((p) => p.path)];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${ORIGIN}${u === "/" ? "/" : u}</loc><lastmod>${today}</lastmod></url>`).join("\n")}
</urlset>
`;
await writeFile(`${DIR}/sitemap.xml`, sitemap);
console.log(`Wrote sitemap.xml (${urls.length} URLs, lastmod ${today})`);
