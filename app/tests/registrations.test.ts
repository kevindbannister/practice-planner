import { test } from "node:test";
import assert from "node:assert/strict";
import { REG_TYPES, answersFromForm, asText, checks, clientQuestions, clientUpdates, deadline, missingFields, progress, readRegistration, regType, saDeadline, shownFields, startAnswers, typesFor } from "../src/lib/registrations";
import { cleanField } from "../src/lib/forms";

const sole = { Key: "C1", Title: "Jo Bright", Kind: "Individual", NINumber: "QQ123456C", Email: "jo@x.example", HomeAddress: "1 High St", DateOfBirth: "1980-02-03" };
const co = { Key: "C2", Title: "Lee Plumbing Ltd", Kind: "Ltd", CompanyNumber: "01234567", RegisteredOffice: "2 Low Rd", CTUTR: "1234567890" };

test("registrations: every type is well formed", () => {
  const keys = new Set<string>();
  for (const t of REG_TYPES) {
    assert.ok(!keys.has(t.key), t.key); keys.add(t.key);
    assert.ok(t.source.startsWith("https://"), t.key);
    const ids = new Set<string>();
    for (const s of t.sections) for (const f of s.fields) {
      // the same id may appear once per kind of client, never twice for one kind
      for (const k of f.who || ["Ltd", "LLP", "Individual", "Partnership", "Trust"]) { assert.ok(!ids.has(`${k}:${f.id}`), `${t.key} ${f.id}`); ids.add(`${k}:${f.id}`); }
      if (f.type === "choice") assert.ok((f.options || []).length >= 2, `${t.key} ${f.id}`);
      if (f.when) assert.ok(t.sections.some((x) => x.fields.some((y) => y.id === f.when!.id)), `${t.key} ${f.id} when`);
    }
    for (const n of t.needs || []) assert.ok(regType(n.type), n.type);
  }
  assert.deepEqual(typesFor("Trust").map((t) => t.key).includes("trs"), true);
  assert.equal(typesFor("Individual").some((t) => t.key === "ct"), false);
});

test("registrations: answers start from the client, kind decides the questions", () => {
  const vat = regType("vat")!;
  const a = startAnswers(vat, sole);
  assert.equal(a.pnino, "QQ123456C");
  assert.equal(a.pname, "Jo Bright");
  assert.equal(a.crn, undefined);
  const b = startAnswers(vat, co);
  assert.equal(b.crn, "01234567");
  assert.equal(b.pname, undefined);
  assert.ok(shownFields(vat, "Ltd", b).some((x) => x.field.id === "dirname"));
  assert.ok(!shownFields(vat, "Individual", a).some((x) => x.field.id === "dirname"));
  // conditional questions
  assert.ok(!shownFields(vat, "Ltd", {}).some((x) => x.field.id === "exceeded"));
  assert.ok(shownFields(vat, "Ltd", { reason: "Over the threshold in the last 12 months" }).some((x) => x.field.id === "exceeded"));
  const p = progress(vat, "Individual", a);
  assert.ok(p.done > 0 && p.done < p.total);
  assert.equal(missingFields(vat, "Individual", a).some((f) => f.id === "pnino"), false);
});

test("registrations: client questions leave out practice-only and answered ones, and become valid form fields", () => {
  const vat = regType("vat")!;
  const qs = clientQuestions(vat, "Individual", startAnswers(vat, sole));
  assert.ok(!qs.some((f) => f.id === "reason" || f.id === "scheme" || f.id === "agentok"));
  assert.ok(!qs.some((f) => f.id === "pnino"));
  assert.ok(qs.some((f) => f.id === "past12"));
  for (const f of qs) assert.deepEqual(cleanField(f), f);
  assert.deepEqual(answersFromForm({ past12: "" , pnino: "QQ123456C" }, { past12: "95,000", pnino: "QQ123456C", x: " " }), [{ id: "past12", from: "", to: "95,000" }]);
});

test("registrations: deadlines", () => {
  assert.deepEqual(deadline("vat", { reason: "Over the threshold in the last 12 months", exceeded: "2026-08-14" }), { date: "2026-09-30", label: "Register by (30 days after the end of the month it went over)", also: { date: "2026-10-01", label: "Registered from" } });
  assert.equal(deadline("vat", { reason: "Expect to go over in the next 30 days", expected: "2026-12-20" })!.date, "2027-01-19");
  assert.equal(deadline("vat", { reason: "Voluntary" }), undefined);
  assert.deepEqual(deadline("paye", { firstpay: "2027-03-31" }), { date: "2027-03-31", label: "Register before the first payday", also: { date: "2027-01-31", label: "Not before" } });
  assert.equal(deadline("sa-self", { started: "2026-04-06" })!.date, "2027-10-05");
  assert.equal(deadline("sa-self", { started: "2026-04-05" })!.date, "2026-10-05");
  assert.equal(saDeadline(new Date("2027-01-10T00:00:00Z")), "2027-10-05");
  assert.equal(deadline("ct", { started: "2026-11-30" })!.date, "2027-02-28");
  assert.equal(deadline("trs", { created: "2026-12-01" })!.date, "2027-03-01");
  assert.equal(deadline("pension", { duties: "2026-10-31" })!.date, "2027-03-31");
});

test("registrations: checks", () => {
  const vat = checks("vat", "Ltd", { past12: "£95,000", reason: "Over the threshold in the last 12 months", next12: "200000", scheme: "Flat Rate Scheme" }, co, "2026-12-11");
  assert.ok(vat.some((c) => c.ok === true && /compulsory/.test(c.text)));
  assert.ok(vat.some((c) => c.ok === false && /Flat Rate/.test(c.text)));
  const cisSole = checks("cis-sub", "Individual", { gross: "Yes", turnover: "25000" }, { ...sole, UTR: "1234567890" }, "2026-12-11");
  assert.ok(cisSole.some((c) => c.ok === false && /£30,000/.test(c.text)));
  const cisCo = checks("cis-sub", "Ltd", { gross: "Yes", turnover: "95000", people: "4" }, co, "2026-12-11");
  assert.ok(cisCo.some((c) => c.ok === false && /£100,000/.test(c.text)));
  assert.ok(checks("cis-sub", "Ltd", { gross: "Yes", turnover: "65000", people: "2" }, co, "2026-12-11").some((c) => c.ok === true));
  // a sole trader with no UTR needs Self Assessment first
  assert.ok(checks("cis-sub", "Individual", {}, sole, "2026-12-11").some((c) => c.ok === false && /UTR/.test(c.text)));
  assert.ok(checks("mtd-itsa", "Individual", { selfemp: "40000", property: "15000" }, sole, "2026-12-11").some((c) => /06\/04\/2026/.test(c.text)));
  assert.ok(checks("mtd-itsa", "Individual", { selfemp: "25000" }, sole, "2026-12-11").some((c) => /06\/04\/2028/.test(c.text)));
  assert.ok(checks("paye", "Ltd", { firstpay: "2027-06-30" }, co, "2026-12-11").some((c) => /Too early/.test(c.text)));
  assert.ok(checks("paye", "Ltd", { firstpay: "2026-12-01" }, co, "2026-12-11").some((c) => c.ok === false));
});

test("registrations: finishing updates the client, and the record reads back", () => {
  const vat = regType("vat")!;
  const ups = clientUpdates(vat, "Ltd", { answers: { crn: "01234567", trading: "LP Services" }, results: { vatnumber: "GB123456789", effective: "2026-10-01" } }, co);
  assert.deepEqual(ups.map((u) => [u.field, u.to]), [["VATNumber", "GB123456789"], ["VATRegistered", "2026-10-01"], ["TradingName", "LP Services"]]);
  assert.ok(clientUpdates(regType("cis-con")!, "Ltd", { answers: {}, results: {} }, co).some((u) => u.field === "CISStatus" && u.to === "registered"));
  const r = readRegistration({ Key: "RG1", ClientKey: "C2", Type: "vat", Status: "weird", Answers: '{"a":1}', Docs: "nope", Results: "{}" });
  assert.equal(r.status, "gathering");
  assert.deepEqual(r.answers, { a: "1" });
  assert.deepEqual(r.docs, []);
  const text = asText(vat, "Ltd", co, { answers: { crn: "01234567", declare: "yes" } });
  assert.ok(text.includes("Company registration number: 01234567"));
  assert.ok(text.includes("Confirmed"));
});
