import test from "node:test";
import assert from "node:assert/strict";
import { FlaggedMail, archiveMail, captureKeyOf, checkJobs, cleanSubject, defaultTitle, describe, findClient, forwardedFrom, periodsIn, relink, similarTasks, taskFor, taskFromFlagged, topicsOf } from "../src/lib/flaggedMail";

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
  assert.deepEqual(topicsOf("Bank statements for the year end"), ["annual-accounts"]);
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

test("management accounts and annual accounts are told apart", () => {
  assert.deepEqual(topicsOf("Your accounts deadline is approaching"), ["annual-accounts"]);
  assert.deepEqual(topicsOf("Reminder: accounts due 31 December 2026"), ["annual-accounts"]);
  assert.deepEqual(topicsOf("Management accounts for November"), ["management-accounts"]);
  assert.deepEqual(topicsOf("Monthly figures and the MI pack"), ["management-accounts"]);
  assert.deepEqual(topicsOf("Management Accounts Q3"), ["management-accounts"]);
  assert.deepEqual(topicsOf("Company tax return and CT600"), ["corporation-tax"]);
  assert.deepEqual(topicsOf("Your tax return is due"), ["self-assessment"]);
  assert.deepEqual(topicsOf("Can you check the CT on this?"), [], "a bare CT is too vague");
});

test("an annual accounts email matches the annual accounts job, not the management accounts one due sooner", () => {
  const svc = [{ Key: "S-MA", Title: "Management accounts" }, { Key: "S-AA", Title: "Annual accounts" }];
  const js = [
    { Key: "M1", ClientKey: "C1", ServiceKey: "S-MA", Title: "Management accounts Nov 2026", Status: "Open", Deadline: "2026-12-20" },
    { Key: "A1", ClientKey: "C1", ServiceKey: "S-AA", Title: "Accounts YE Mar 2026", Status: "Open", Deadline: "2026-12-31", PeriodEnd: "2026-03-31" },
  ];
  const fwd = mail({ subject: "FW: Your accounts filing deadline is approaching", preview: "From: Companies House <noreply@companieshouse.gov.uk> Your company's accounts for the period ending 31 March 2026 are due by 31 December 2026." });
  const hit = checkJobs(fwd, "C1", js, svc);
  assert.equal(hit.kind, "match"); assert.equal(hit.kind === "match" && hit.job.Key, "A1");
  assert.equal(hit.kind === "match" && hit.topic, "annual-accounts");
  const mgmt = checkJobs(mail({ subject: "Management accounts for November", preview: "" }), "C1", js, svc);
  assert.equal(mgmt.kind === "match" && mgmt.job.Key, "M1");
  // only a management accounts job: an annual accounts email does not claim it
  const none = checkJobs(fwd, "C1", [js[0]], svc);
  assert.equal(none.kind, "other-jobs");
});

test("among several jobs of the same kind, the one for the period the email mentions wins, else the next due", () => {
  const svc = [{ Key: "S-VAT", Title: "VAT returns" }];
  const js = [
    { Key: "V1", ClientKey: "C1", ServiceKey: "S-VAT", Title: "VAT Sep 2026", Status: "Open", Deadline: "2026-11-07", PeriodEnd: "2026-09-30" },
    { Key: "V2", ClientKey: "C1", ServiceKey: "S-VAT", Title: "VAT Dec 2026", Status: "Open", Deadline: "2027-02-07", PeriodEnd: "2026-12-31" },
  ];
  const dec = checkJobs(mail({ subject: "VAT for the quarter to December 2026", preview: "" }), "C1", js, svc);
  assert.equal(dec.kind === "match" && dec.job.Key, "V2"); assert.equal(dec.kind === "match" && dec.why, "the period it mentions");
  assert.deepEqual(dec.kind === "match" && dec.alternatives.map((j) => j.Key), ["V1"]);
  const plain = checkJobs(mail({ subject: "VAT question", preview: "" }), "C1", js, svc);
  assert.equal(plain.kind === "match" && plain.job.Key, "V1");
  assert.deepEqual([...periodsIn("31/03/2026 and March 2027").months].sort(), ["2026-03", "2027-03"]);
});

test("a forwarded email is matched to the client who sent it on, or a client it names", () => {
  const clients = [{ Key: "C1", Title: "Acme Ltd", Email: "boss@acme.example" }, { Key: "C2", Title: "Brown & Co" }] as never[];
  const fwd = mail({ address: "me@practice.example", subject: "Fwd: deadline", preview: "---------- Forwarded message --------- From: Boss <boss@acme.example> Date: ..." });
  assert.equal(forwardedFrom(fwd), "boss@acme.example");
  assert.deepEqual(findClient(fwd, clients, []), { key: "C1", by: "forwarded" });
  const named = mail({ address: "noreply@hmrc.example", subject: "Brown and Co Limited: VAT", preview: "" });
  assert.deepEqual(findClient(named, clients, []), { key: "C2", by: "name" });
  assert.equal(findClient(mail({ address: "x@y.example", subject: "Hello", preview: "" }), clients, []), undefined);
  assert.equal(cleanSubject("RE: FW: Accounts"), "Accounts");
  assert.equal(defaultTitle(mail({ subject: "Fwd: Accounts due" })), "Accounts due");
});

test("open tasks that look like the same thing are pointed out", () => {
  const m = mail({ subject: "FW: Accounts deadline approaching", preview: "" });
  const tasks = [
    { Key: "T1", ClientKey: "C1", Title: "Chase records for the year-end accounts", Status: "Open" },
    { Key: "T2", ClientKey: "C1", Title: "Payroll for December", Status: "Open" },
    { Key: "T3", ClientKey: "C1", Title: "Accounts deadline approaching", Status: "Done" },
    { Key: "T4", ClientKey: "C2", Title: "Year-end accounts", Status: "Open" },
    { Key: "T5", ClientKey: "C1", Title: "Management accounts Nov", Status: "Open" },
  ];
  assert.deepEqual(similarTasks(m, "C1", tasks).map((t) => t.Key), ["T1"]);
  assert.deepEqual(similarTasks(m, undefined, tasks), []);
});
