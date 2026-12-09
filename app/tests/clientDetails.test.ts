import test from "node:test";
import assert from "node:assert/strict";
import { gapsFor, patchFor, problemWith, readPrefs, review, yearEndWords } from "../src/lib/clientDetails";

const none = readPrefs(undefined);
const keys = (c: any, svc: string[] = [], p = none) => gapsFor(c, new Set(svc), p).map((g) => `${g.key}:${g.state}`);

test("what's asked depends on the kind of client and the work", () => {
  const ltd = { Key: "A", Title: "A Ltd", Kind: "Ltd", Email: "a@a.example", Mobile: "07700 900123", ContactFirst: "Ann", RegisteredOffice: "1 St", CompanyNumber: "01234567", CHAuthCode: "ABC123", CTUTR: "1234567890" };
  assert.deepEqual(keys(ltd), ["yearEnd:missing"]);
  const person = { Key: "P", Title: "Pat", Kind: "Individual", Email: "p@p.example", Mobile: "07700900123", HomeAddress: "2 Rd" };
  assert.deepEqual(keys(person), ["utr:missing", "ni:missing", "dob:missing"]);
  // a sole trader whose accounts and VAT you do needs a year end and VAT number too
  assert.deepEqual(keys(person, ["SE_ACCOUNTS", "VAT"]), ["yearEnd:missing", "utr:missing", "ni:missing", "dob:missing", "vat:missing"]);
});

test("stored values in the wrong shape are flagged, and good ones aren't", () => {
  const c = { Key: "B", Title: "B", Kind: "Ltd", Email: "not an email", Mobile: "123", YearEnd: "03-31", ContactFirst: "x", RegisteredOffice: "x", CompanyNumber: "123", CHAuthCode: "ABC123", CTUTR: "1234567890" };
  assert.deepEqual(keys(c), ["email:wrong", "phone:wrong", "companyNumber:wrong"]);
  assert.equal(problemWith("yearEnd", "31 March"), "");
  assert.equal(problemWith("yearEnd", "03-31"), "");
  assert.match(problemWith("yearEnd", "soon"), /day and month/);
  assert.equal(problemWith("email", "a@b.example; c@d.example"), "");
});

test("typed values are stored the way the planner keeps them", () => {
  assert.deepEqual(patchFor("yearEnd", {}, "31/12"), { YearEnd: "12-31" });
  assert.deepEqual(patchFor("yearEnd", {}, "30 June"), { YearEnd: "06-30" });
  assert.deepEqual(patchFor("contact", {}, "Mary Ann Jones"), { ContactFirst: "Mary Ann", ContactLast: "Jones" });
  assert.deepEqual(patchFor("utr", {}, "12345 67890"), { UTR: "1234567890" });
  assert.deepEqual(patchFor("address", { Kind: "Individual" }, "1 High St"), { HomeAddress: "1 High St" });
  assert.deepEqual(patchFor("address", { Kind: "Ltd" }, "1 High St"), { RegisteredOffice: "1 High St" });
  assert.equal(yearEndWords("03-31"), "31 March");
});

test("checks can be turned off, optional ones on, and items marked not needed for one client", () => {
  const c = { Key: "C", Title: "C", Kind: "Individual" };
  assert.ok(!keys(c, [], readPrefs({ off: ["email"] })).some((k) => k.startsWith("email")));
  assert.ok(keys(c, [], readPrefs({ on: ["partner"] })).includes("partner:missing"));
  assert.ok(!keys(c).includes("partner:missing"));
  assert.ok(!keys(c, [], readPrefs({ notNeeded: { C: ["phone"] } })).some((k) => k.startsWith("phone")));
  assert.ok(keys({ ...c, Key: "D" }, [], readPrefs({ notNeeded: { C: ["phone"] } })).includes("phone:missing"));
});

test("the review counts each item and lists the clients with most to fill first", () => {
  const r = review([{ Key: "X", Title: "Zed", Kind: "Individual", Email: "z@z.example" }, { Key: "Y", Title: "Amy", Kind: "Individual" }, { Key: "Z", Title: "Done", Kind: "Partnership", Email: "d@d.example", Mobile: "07700900123", ContactFirst: "D", TradingAddress: "x" }], () => new Set(), none);
  assert.equal(r.checked, 3);
  assert.deepEqual(r.rows.map((x) => x.client.Title), ["Amy", "Zed"]);
  assert.equal(r.counts.get("email"), 1);
  assert.equal(r.counts.get("utr"), 2);
});

test("completeness: share of the checks that apply, leaving out ones marked not needed", async () => {
  const { completeness, readPrefs } = await import("../src/lib/clientDetails");
  const prefs = readPrefs(undefined);
  const c: any = { Key: "C9", Kind: "Ltd", Email: "a@b.example", Mobile: "07700900123", ContactFirst: "Anna", YearEnd: "03-31", RegisteredOffice: "1 Mill Lane, Leeds LS1 4AB", CompanyNumber: "01234567", CHAuthCode: "ABC123" };
  const r = completeness(c, new Set(), prefs);
  assert.deepEqual(r.gaps.map((g) => g.key), ["ctUtr"]);
  assert.equal(r.pct, Math.round(((r.checked - 1) / r.checked) * 100));
  const skipped = completeness(c, new Set(), { ...prefs, notNeeded: { C9: ["ctUtr"] } });
  assert.equal(skipped.gaps.length, 0); assert.equal(skipped.pct, 100); assert.equal(skipped.checked, r.checked - 1);
});
