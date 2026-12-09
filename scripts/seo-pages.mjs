import { mkdir, readFile, writeFile } from "node:fs/promises";

const DIR = "dist"; // vite build ka output folder
const path = "/services/website-development";
const url = `https://www.nikhilpaharia.online${path}`;
const title = "Website Development in Guwahati | Nikhil Paharia";

const description = "Fast, mobile-friendly websites, landing pages and web apps for businesses in Assam, from ₹4,999. Free quote on WhatsApp.";

let html = await readFile(`${DIR}/index.html`, "utf8");

function swap(pattern, value) {
  if (!pattern.test(html)) throw new Error(`Tag nahi mila: ${pattern}`);
  html = html.replace(pattern, (_, start, end) => start + value + end);
}

swap(/(<title>)[\s\S]*?(<\/title>)/, title);
swap(/(<link\s+rel="canonical"\s+href=")[^"]*(")/, url);
swap(/(<meta\s+property="og:url"\s+content=")[^"]*(")/, url);
swap(/(<meta\s+property="og:title"\s+content=")[^"]*(")/, title);
swap(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/, title);

swap(/(<meta\s+name="description"\s+content=")[^"]*(")/, description);
swap(/(<meta\s+property="og:description"\s+content=")[^"]*(")/, description);
swap(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/, description);

await mkdir(`${DIR}${path}`, { recursive: true });
await writeFile(`${DIR}${path}/index.html`, html);
console.log("Bana:", path);
