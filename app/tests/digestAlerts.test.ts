import assert from "node:assert/strict";
import { test } from "node:test";
import { digestFor } from "../src/server/digest";

const clients = [{ Key: "C1", Title: "Acme Ltd", Manager: "Kevin" }, { Key: "C2", Title: "Other Ltd", Manager: "Sam" }] as never[];
const alerts = (key: string, at: string, lines: string[]) => ({ Key: `reporting.alerts.${key}`, Value: JSON.stringify({ at, month: "2026-10", lines }) });
const base = { clients, jobs: [], assessments: [], onboardings: [], records: [] };

test("KPI alerts raised when a client's figures were read appear in that client's manager's morning email", () => {
  const d = digestFor({ name: "Kevin", role: "staff", email: "k@x.uk" }, { ...base, settings: [alerts("C1", "2026-11-08T10:00:00Z", ["Gross Profit Margin: is less than 45% (now 38%)"]), alerts("C2", "2026-11-08T10:00:00Z", ["Cash on Hand: is less than £5,000 (now £200)"])] as never[] }, "2026-11-09");
  const s = d.sections.find((x) => /KPI alerts/.test(x.title))!;
  assert.deepEqual(s.items, ["Acme Ltd: Gross Profit Margin: is less than 45% (now 38%)"]);
});

test("old KPI alerts are left out", () => {
  const d = digestFor({ name: "Kevin", role: "staff", email: "k@x.uk" }, { ...base, settings: [alerts("C1", "2026-08-01T10:00:00Z", ["Gross Profit Margin: is less than 45% (now 38%)"])] as never[] }, "2026-11-09");
  assert.equal(d.sections.length, 0);
});

// V45.65: the redesigned morning email
import { digestText } from "../src/server/digest";
const jobs = [
  { Key: "J1", ClientKey: "C1", Title: "VAT return", Deadline: "2026-11-01", Status: "Open", PeriodEnd: "2026-09-30" },
  { Key: "J2", ClientKey: "C1", Title: "Payroll", Deadline: "2026-11-12", Status: "Open" },
  { Key: "J3", ClientKey: "C1", Title: "Accounts", Deadline: "2026-11-30", Status: "Open" },
  { Key: "J4", ClientKey: "C1", Title: "Next year", Deadline: "2027-03-01", Status: "Open" },
  { Key: "J5", ClientKey: "C2", Title: "Not mine", Deadline: "2026-11-01", Status: "Open" },
] as never[];
const tasks = [
  { Key: "T1", Title: "Chase bank statements", AssignedUser: "Kevin", Status: "Open", DueDate: "2026-11-10", ClientKey: "C1" },
  { Key: "T2", Title: "Shared with me", AssignedUser: "Sam", People: "Kevin; Ann", Status: "Open", DueDate: "2026-11-08" },
  { Key: "T3", Title: "Done already", AssignedUser: "Kevin", Status: "Done", DueDate: "2026-11-09" },
  { Key: "T4", Title: "Far off", AssignedUser: "Kevin", Status: "Open", DueDate: "2026-12-30" },
] as never[];

test("the morning email: overdue, the next 7 days, your tasks, then the next 30 days, with figures and a subject that says what's waiting", () => {
  const d = digestFor({ name: "Kevin", role: "staff", email: "k@x.uk" }, { ...base, jobs, tasks, settings: [] } as never, "2026-11-09");
  assert.deepEqual(d.sections.map((s) => s.key), ["overdue", "week", "tasks", "month"]);
  assert.deepEqual(d.stats, { overdue: 1, week: 1, tasks: 2, month: 1 });
  assert.equal(d.sections[0].rows[0].chip, "8 days late");
  assert.match(d.sections[0].rows[0].what, /VAT return · period to 30 Sept?/);
  assert.equal(d.sections[1].rows[0].chip, "due Thu 12 Nov");
  assert.deepEqual(d.sections[2].rows.map((r) => r.what), ["Shared with me", "Chase bank statements"]);
  assert.equal(d.sections[2].rows[0].client, "Practice");
  assert.equal(d.count, 4, "the 30-day list is not counted as something to do today");
  assert.equal(d.subject, "Xproflow · Mon 9 Nov: 1 overdue, 1 due this week, 2 tasks");
});

test("the email's HTML is laid out like the app, links clients back to it, and shows text from records as text", () => {
  const evil = [{ Key: "C1", Title: "<img src=x onerror=alert(1)> & Co", Manager: "Kevin" }] as never[];
  const d = digestFor({ name: "Kevin", role: "staff", email: "k@x.uk" }, { ...base, clients: evil, jobs, tasks: [], settings: [] } as never, "2026-11-09");
  const { html, text } = digestText(d, "https://planner.example/");
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /Good morning, Kevin/); assert.match(html, /Monday 9 November/);
  assert.match(html, /href="https:\/\/planner\.example\/#\/clients\/C1"/);
  assert.match(html, /Open Xproflow/);
  assert.ok(!html.includes("<img src=x"), "client names are escaped");
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; &amp; Co/);
  assert.match(text, /Open Xproflow: https:\/\/planner\.example/);
  const none = digestText(digestFor({ name: "Kevin", role: "staff", email: "k@x.uk" }, { ...base, settings: [] } as never, "2026-11-09"), "the planner");
  assert.match(none.html, /Nothing is overdue or due in the next 30 days/);
  assert.ok(!/Open Xproflow<\/a>/.test(none.html), "no button without a real https address");
});

test("scheduled reports whose day has come appear in the morning email of the client's manager", () => {
  const sch = { Key: "report.schedule.a", Value: JSON.stringify({ id: "a", name: "Monthly pack", template: "b:Monthly report, modern", kind: "month", clients: ["C1", "C2"], day: 3, on: true }) };
  const d = digestFor({ name: "Kevin", role: "staff", email: "k@x.uk" }, { ...base, settings: [sch] } as never, "2026-12-03");
  const sec = d.sections.find((s) => s.key === "reports")!;
  assert.deepEqual(sec.items, ["Acme Ltd: Monthly pack, November 2026: open Reporting to make the draft (due today)"]);
  const early = digestFor({ name: "Kevin", role: "staff", email: "k@x.uk" }, { ...base, settings: [sch] } as never, "2026-12-02");
  assert.equal(early.sections.find((s) => s.key === "reports"), undefined);
});
