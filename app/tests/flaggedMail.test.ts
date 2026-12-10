import test from "node:test";
import assert from "node:assert/strict";
import { FlaggedMail, archiveMail, captureKeyOf, checkJobs, describe, relink, taskFor, taskFromFlagged, topicsOf } from "../src/lib/flaggedMail";

const mail = (o: Partial<FlaggedMail> = {}): FlaggedMail => ({ id: "AAA", internetId: "<x1@mail>", subject: "VAT return question", from: "Jo Bright", address: "jo@brightbakes.example", received: "2026-12-09T10:00:00Z", preview: "Does the van go through the VAT return?", isRead: false, link: "https://outlook.office.com/mail/inbox/id/AAA", ...o });
const services = [{ Key: "S-VAT", Title: "VAT returns" }, { Key: "S-ACC", Title: "Year-end accounts" }, { Key: "S-PAY", Title: "Payroll" }];
const jobs = [
  { Key: "J1", ClientKey: "C1", ServiceKey: "S-ACC", Title: "Accounts 2026", Status: "Open", Deadline: "2027-03-31" },
  { Key: "J2", ClientKey: "C1", ServiceKey: "S-VAT", Title: "VAT Dec 2026", Status: "Open", Deadline: "2027-02-07", StageName: "Records" },
  { Key: "J3", ClientKey: "C1", ServiceKey: "S-VAT", Title: "VAT Sep 2026", Status: "Complete", Deadline: "2026-11-07" },
  { Key: "J4", ClientKey: "C2", ServiceKey: "S-PAY", Title: "Payroll Dec", Status: "Open" },
];

test("what an email is about is read from plain words", () => {
  assert.deepEqual(topicsOf("Two new starters for payroll"), ["payroll"]);
  assert.deepEqual(topicsOf("Bank statements for the year end"), ["accounts"]);
  assert.deepEqual(topicsOf("Lunch?"), []);
});

test("it says when a job for the email is already set up, and otherwise which jobs are open", () => {
  const hit = checkJobs(mail(), "C1", jobs, services);
  assert.equal(hit.kind, "match"); assert.equal(hit.kind === "match" && hit.job.Key, "J2", "the open VAT job, not the finished one");
  const other = checkJobs(mail({ subject: "Payroll starters", preview: "" }), "C1", jobs, services);
  assert.equal(other.kind, "other-jobs"); assert.deepEqual(other.kind === "other-jobs" && other.jobs.map((j) => j.Key), ["J2", "J1"]);
  assert.equal(checkJobs(mail(), "C3", jobs, services).kind, "no-jobs");
  assert.equal(checkJobs(mail(), undefined, jobs, services).kind, "no-client");
});

test("a task from a flagged email carries the email's details and link, joins the job, and is tied to the email", () => {
  const { row } = taskFromFlagged(mail(), { title: "Bright Bakes: VAT return question", clientKey: "C1", area: "client", jobKey: "J2", due: "2026-12-12" }, { user: "Kevin", now: "2026-12-10T09:00:00Z", key: "T1" });
  assert.ok(row);
  assert.equal(row!.ClientKey, "C1"); assert.equal(row!.Area, "client"); assert.equal(row!.JobKey, "J2"); assert.equal(row!.DueDate, "2026-12-12"); assert.equal(row!.AssignedUser, "Kevin");
  assert.equal(row!.CaptureKey, "mail:<x1@mail>");
  assert.match(String(row!.Description), /Jo Bright <jo@brightbakes.example>/);
  assert.match(String(row!.Description), /Open the email: https:\/\/outlook.office.com\/mail\/inbox\/id\/AAA/);
  const practice = taskFromFlagged(mail(), { title: "Renew PI", area: "practice" }, { user: "Kevin", now: "n", key: "T2" }).row!;
  assert.equal(practice.Area, "practice"); assert.equal(practice.ClientKey, "");
  assert.equal(taskFromFlagged(mail(), { title: "  ", area: "inbox" }, { user: "K", now: "n", key: "T3" }).error, "A task needs a title.");
});

test("the task already made from an email is found even after the email has moved", () => {
  const tasks = [{ Key: "T1", CaptureKey: captureKeyOf(mail()), Status: "Open", Description: "" }];
  assert.equal(taskFor(mail({ id: "NEW-ID", link: "https://outlook.office.com/mail/archive/id/NEW" }), tasks)?.Key, "T1");
  assert.equal(taskFor(mail(), [{ ...tasks[0], Status: "Cancelled" }]), undefined);
  assert.equal(relink("Open the email: OLD", "OLD", "NEW"), "Open the email: NEW");
  assert.equal(relink("Open the email: OLD", "OLD", ""), "Open the email: OLD");
  assert.match(describe(mail({ preview: "" })), /^From an email by Jo Bright/);
});

test("archiving takes the flag off, marks it read and moves it to Archive, giving the new link", async () => {
  const calls: [string, string, unknown][] = [];
  const graph = {
    patch: async (p: string, b: unknown) => { calls.push(["PATCH", p, b]); return {}; },
    post: async (p: string, b: unknown) => { calls.push(["POST", p, b]); return { id: "NEW", webLink: "https://outlook.office.com/mail/archive/id/NEW" }; },
  } as any;
  const r = await archiveMail(graph, "AAA");
  assert.deepEqual(calls[0], ["PATCH", "/me/messages/AAA", { flag: { flagStatus: "notFlagged" }, isRead: true }]);
  assert.deepEqual(calls[1], ["POST", "/me/messages/AAA/move", { destinationId: "archive" }]);
  assert.deepEqual(r, { id: "NEW", link: "https://outlook.office.com/mail/archive/id/NEW" });
});
