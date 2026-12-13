import test from "node:test";
import assert from "node:assert/strict";
import { applyQuotation, fill, invoiceTotals, newDoc, nextNumber, rupeesInWords, toSpec, validateDoc, type DocType } from "../shared/documents.js";
import { bookStorePreset } from "../shared/quotation.js";

const TYPES: DocType[] = ["invoice", "receipt", "agreement", "nda", "handover", "privacy", "terms", "refund"];

test("rupees in words uses Indian grouping", () => {
  assert.equal(rupeesInWords(0), "Rupees Zero Only");
  assert.equal(rupeesInWords(1800), "Rupees One Thousand Eight Hundred Only");
  assert.equal(rupeesInWords(6000), "Rupees Six Thousand Only");
  assert.equal(rupeesInWords(250000), "Rupees Two Lakh Fifty Thousand Only");
  assert.equal(rupeesInWords(12345678), "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only");
});

test("invoice maths: tax, paid, balance; never negative", () => {
  assert.deepEqual(invoiceTotals({ items: [{ item: "a", amount: 1000 }, { item: "b", amount: 500 }], taxPercent: 18, paid: 300 }), { subtotal: 1500, tax: 270, total: 1770, paid: 300, balance: 1470 });
  assert.equal(invoiceTotals({ items: [{ item: "a", amount: 100 }], taxPercent: 0, paid: 999 }).balance, 0);
});

test("numbers continue per type and year", () => {
  assert.equal(nextNumber("invoice", "2026-12-08", []), "INV-2026-001");
  assert.equal(nextNumber("invoice", "2026-12-08", ["INV-2026-004", "RCT-2026-009", "INV-2025-050"]), "INV-2026-005");
  assert.equal(nextNumber("nda", "2027-01-01", ["NDA-2026-003"]), "NDA-2027-001");
});

test("every document type builds a spec once its required fields are filled", () => {
  for (const t of TYPES) {
    const d = newDoc(t, "2026-12-08", []);
    d.clientName = "Rahul Sharma"; d.business = "Sharma Books"; d.email = "hello@sharmabooks.in";
    assert.deepEqual(validateDoc(d), [], t);
    const s = toSpec(d);
    assert.ok(s.title && s.meta.length && s.blocks.length, t);
  }
});

test("tokens are filled and unknown/empty ones stay visible as [token]", () => {
  assert.equal(fill("Mail {{email}} for {{business}}", { email: "a@b.in", business: "" }), "Mail a@b.in for [business]");
  const d = newDoc("privacy", "2026-12-08"); d.business = "Sharma Books"; d.email = "hello@sharmabooks.in";
  const text = JSON.stringify(toSpec(d).blocks);
  assert.ok(text.includes("Sharma Books") && text.includes("hello@sharmabooks.in"));
  assert.ok(text.includes("[site]") && !text.includes("{{"));
});

test("policies need a business name and have no signature; contracts have one", () => {
  const p = newDoc("terms", "2026-12-08");
  assert.match(validateDoc(p).join(" "), /business/i);
  assert.equal(toSpec(p).signature, null);
  assert.ok(toSpec(newDoc("agreement", "2026-12-08")).signature);
  assert.equal(toSpec(newDoc("receipt", "2026-12-08")).signature?.left, null);
});

test("validation catches over-payment and bad receipts", () => {
  const inv = newDoc("invoice", "2026-12-08"); inv.clientName = "X"; inv.paid = 99999;
  assert.match(validateDoc(inv).join(" "), /more than the total/);
  const r = newDoc("receipt", "2026-12-08"); r.clientName = "X"; r.previouslyPaid = 5500; r.amount = 1800;
  assert.match(validateDoc(r).join(" "), /more than the project total/);
});

test("applyQuotation copies client, money and milestone into invoice/receipt/agreement", () => {
  const q = { ...bookStorePreset("2026-12-08", "QTN-2026-001"), clientName: "Rahul", clientCompany: "Sharma Books", clientPhone: "9876543210" };
  const inv = applyQuotation(newDoc("invoice", "2026-12-08"), q);
  assert.equal(inv.clientName, "Rahul"); assert.equal(inv.items[0].amount, 1800);
  const rc = applyQuotation(newDoc("receipt", "2026-12-08"), q);
  assert.equal(rc.totalProject, 6000); assert.equal(rc.amount, 1800);
  const ag = applyQuotation(newDoc("agreement", "2026-12-08"), q);
  assert.equal(ag.fee, 6000); assert.equal(ag.milestones.length, 3);
});
