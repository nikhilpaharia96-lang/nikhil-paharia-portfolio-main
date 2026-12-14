import test from "node:test";
import assert from "node:assert/strict";
import { DOC_TYPES, MAX_QR_URL_CHARS, decodeDoc, encodeDoc } from "../shared/docLink.js";
import { newDoc, toSpec, validateDoc } from "../shared/documents.js";

const filled = (t: (typeof DOC_TYPES)[number]) => {
  const d = newDoc(t, "2026-12-14", []);
  Object.assign(d, { clientName: "Rahul Sharma", clientCompany: "Sharma Books", clientPhone: "9876543210", clientEmail: "rahul@sharmabooks.in", clientAddress: "MG Road, Guwahati", business: "Sharma Books", site: "www.sharmabooks.in", email: "hello@sharmabooks.in", phone: "9876543210", address: "MG Road, Guwahati" });
  if (t === "invoice") d.upi = "nikhil@okhdfc";
  return d;
};

test("every document type round-trips through its client link and fits in a QR", async () => {
  assert.equal(DOC_TYPES.length, 13);
  for (const t of DOC_TYPES) {
    const d = filled(t);
    assert.deepEqual(validateDoc(d), [], t);
    const token = await encodeDoc(d);
    assert.ok(`https://www.nikhilpaharia.online/d#${token}`.length <= MAX_QR_URL_CHARS, `${t}: ${token.length}`);
    const back = await decodeDoc(token);
    assert.deepEqual(back, d, t);
    assert.deepEqual(toSpec(back!), toSpec(d), t);
  }
});

test("document links reject junk, tampering, wrong types and invalid content", async () => {
  assert.equal(await decodeDoc(""), null);
  assert.equal(await decodeDoc("not a token!"), null);
  assert.equal(await decodeDoc("AAAA"), null);
  const token = await encodeDoc(filled("invoice"));
  assert.equal(await decodeDoc(token.slice(0, -10)), null);
  const wrongShape = await encodeDoc({ ...filled("invoice"), items: [{ item: "x", amount: "9" as unknown as number }] });
  assert.equal(await decodeDoc(wrongShape), null);
  const invalid = await encodeDoc({ ...filled("invoice"), paid: 999999 }); // paid more than total fails validateDoc
  assert.equal(await decodeDoc(invalid), null);
  const badDate = await encodeDoc({ ...filled("receipt"), startDate: "tomorrow" });
  assert.equal(await decodeDoc(badDate), null);
  const bomb = await encodeDoc({ ...filled("nda"), purpose: "a".repeat(600_000) });
  assert.equal(await decodeDoc(bomb), null);
});
