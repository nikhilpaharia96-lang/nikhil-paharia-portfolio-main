import test from "node:test";
import assert from "node:assert/strict";
import { decodeQuotation, encodeQuotation, fitsInQr, MAX_DECODED_BYTES, MAX_QR_URL_CHARS } from "../shared/quotationLink.js";
import { TEMPLATES, fromTemplate } from "../shared/quotationTemplates.js";
import { sumItems, validateQuotation, bookStorePreset } from "../shared/quotation.js";
import { isPrivatePath } from "../src/lib/privatePath.js";

test("client link round-trips a full quotation and stays a sensible size", async () => {
  const q = { ...bookStorePreset("2026-12-08", "QTN-2026-001"), clientName: "Rahul Sharma — ₹ test", status: "sent" as const };
  const token = await encodeQuotation(q);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.ok(token.length < 1200, `token ${token.length} chars`);
  assert.deepEqual(await decodeQuotation(token), q);
});

test("decode rejects junk, tampering, wrong shapes and decompression bombs", async () => {
  assert.equal(await decodeQuotation(""), null);
  assert.equal(await decodeQuotation("not a token!"), null);
  assert.equal(await decodeQuotation("AAAA"), null);
  const q = bookStorePreset("2026-12-08", "QTN-2026-001");
  const token = await encodeQuotation(q);
  assert.equal(await decodeQuotation(token.slice(0, -12)), null);
  // valid JSON, wrong shape
  const bad = await encodeQuotation({ ...q, items: [{ item: "x", basis: "", amount: "9" as unknown as number }] });
  assert.equal(await decodeQuotation(bad), null);
  // totals that fail validation (milestones != 100%)
  assert.equal(await decodeQuotation(await encodeQuotation({ ...q, milestones: [{ label: "a", percent: 10 }] })), null);
  // bomb: a huge, highly compressible payload must be refused, not expanded
  const bomb = await encodeQuotation({ ...q, intro: "a".repeat(MAX_DECODED_BYTES * 2) });
  assert.equal(await decodeQuotation(bomb), null);
});

test("every template is a valid quotation with a 100% payment split; restaurant has monthly services", () => {
  for (const t of TEMPLATES) {
    const q = fromTemplate(t.id, "2026-12-08", "QTN-2026-001");
    assert.deepEqual(validateQuotation(q), [], t.id);
  }
  const r = fromTemplate("restaurant", "2026-12-08", "QTN-2026-002");
  assert.equal(sumItems(r.items), 12000);
  assert.equal(sumItems(r.recurring), 10000);
  assert.equal(fromTemplate("bookstore", "2026-12-08", "x").recurring.length, 0);
});

test("private paths (admin and client quote view) are excluded from tracking", () => {
  for (const p of ["/admin", "/admin/", "/q", "/q/", "/q?x=1", "/d", "/d/"]) assert.ok(isPrivatePath(p), p);
  for (const p of ["/", "/quote", "/queries", "/docs", "/services/website-development", "/administration-fees"]) assert.ok(!isPrivatePath(p), p);
});

test("link is short enough for a QR code for all templates, even with edits; heavy edits still round-trip", async () => {
  for (const t of TEMPLATES) {
    const q = { ...fromTemplate(t.id, "2026-12-08", "QTN-2026-014"), clientName: "Anita Das", clientCompany: "Spice Route Restaurant", clientPhone: "9876543210", status: "sent" as const };
    q.items = q.items.map((i, k) => (k === 0 ? { ...i, amount: i.amount + 500 } : i));
    const token = await encodeQuotation(q);
    assert.ok(`https://www.nikhilpaharia.online/q#${token}`.length <= MAX_QR_URL_CHARS, `${t.id}: ${token.length}`);
    assert.deepEqual(await decodeQuotation(token), q);
  }
  const heavy = { ...bookStorePreset("2026-12-08", "QTN-2026-020"), termGroups: [{ heading: "Custom", points: ["x ".repeat(600)] }] };
  const token = await encodeQuotation(heavy);
  assert.deepEqual(await decodeQuotation(token), heavy);
  assert.equal(fitsInQr(`https://www.nikhilpaharia.online/q#${"a".repeat(2000)}`), false);
});

test("tokens that claim another template/shape are rejected", async () => {
  const q = bookStorePreset("2026-12-08", "QTN-2026-001");
  const token = await encodeQuotation({ ...q, template: "restaurant" });
  const back = await decodeQuotation(token);
  assert.equal(back?.template, "restaurant");
  assert.equal(await decodeQuotation(await encodeQuotation({ ...q, clientName: 5 as unknown as string })), null);
});
