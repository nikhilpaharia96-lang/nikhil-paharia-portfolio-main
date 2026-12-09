import test from "node:test";
import assert from "node:assert/strict";
import { addDaysISO, bookStorePreset, nextQuotationNumber, percentTotal, splitMilestones, sumItems, validateQuotation } from "../shared/quotation.js";

const base = () => bookStorePreset("2026-12-07", "QTN-2026-001");

test("bookstore preset totals ₹6,000 and splits 30/40/30 exactly", () => {
  const q = base();
  assert.equal(sumItems(q.items), 6000);
  assert.deepEqual(splitMilestones(6000, q.milestones).map((p) => p.amount), [1800, 2400, 1800]);
  assert.deepEqual(validateQuotation(q), []);
});

test("rounding drift lands on the last milestone so amounts always sum to the total", () => {
  const parts = splitMilestones(1001, [{ label: "a", percent: 33 }, { label: "b", percent: 33 }, { label: "c", percent: 34 }]);
  assert.equal(parts.reduce((s, p) => s + p.amount, 0), 1001);
});

test("validation: milestones must total 100%, rows named, total > 0", () => {
  const q = base();
  q.milestones = [{ label: "x", percent: 50 }];
  assert.match(validateQuotation(q).join(" "), /50%/);
  const q2 = base(); q2.items = [{ item: "", basis: "", amount: 0 }];
  assert.ok(validateQuotation(q2).length >= 2);
  const q3 = base(); q3.clientPhone = "123"; q3.clientEmail = "nope"; q3.validDays = 0;
  assert.equal(validateQuotation(q3).length, 3);
});

test("negative / non-finite amounts never reduce the total", () => {
  assert.equal(sumItems([{ item: "a", basis: "", amount: -500 }, { item: "b", basis: "", amount: NaN }, { item: "c", basis: "", amount: 700.4 }]), 700);
  assert.equal(percentTotal([{ label: "a", percent: 30 }, { label: "b", percent: 70 }]), 100);
});

test("numbering continues per year and ignores other years / junk", () => {
  assert.equal(nextQuotationNumber("2026-12-07", []), "QTN-2026-001");
  assert.equal(nextQuotationNumber("2026-12-07", ["QTN-2026-001", "QTN-2026-007", "QTN-2025-099", "custom"]), "QTN-2026-008");
  assert.equal(nextQuotationNumber("2027-01-02", ["QTN-2026-007"]), "QTN-2027-001");
});

test("validity date maths crosses month and year ends", () => {
  assert.equal(addDaysISO("2026-12-07", 15), "2026-12-22");
  assert.equal(addDaysISO("2026-12-25", 15), "2027-01-09");
});
