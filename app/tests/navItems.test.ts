import { test } from "node:test";
import assert from "node:assert/strict";
import { PRACTICE_ITEMS, itemHref, locate } from "../src/lib/navItems";

const at = (hash: string) => locate(hash.replace(/^#\/?/, "").split("/").filter(Boolean));

test("each Practice menu item opens one page", () => {
  assert.deepEqual(PRACTICE_ITEMS.map((i) => i.key), ["plan", "jobs", "tasks", "clients", "sales", "comms", "files", "compliance", "reports"]);
  assert.equal(itemHref("tasks"), "#/plan/tasks");
  assert.equal(itemHref("reports"), "#/practice");
});

test("an address finds its menu item and view", () => {
  assert.deepEqual(at("#/plan"), { item: "plan", key: "week" });
  // Comms holds the Outlook mailbox, what the planner writes, meetings, documents, reminders and receipt requests
  assert.deepEqual(at("#/comms"), { item: "comms", key: "mail" });
  assert.deepEqual(at("#/comms/flagged"), { item: "comms", key: "flagged" });
  assert.deepEqual(at("#/comms/settings"), { item: "comms", key: "mailsettings" });
  assert.deepEqual(at("#/comms/letters"), { item: "comms", key: "letters" });
  assert.deepEqual(at("#/comms/all"), { item: "comms", key: "all" });
  assert.deepEqual(at("#/jobs"), { item: "jobs", key: "list" });
  assert.deepEqual(at("#/jobs/board"), { item: "jobs", key: "board" });
  assert.deepEqual(at("#/jobs/workload"), { item: "jobs", key: "workload" });
  assert.deepEqual(at("#/jobs/table"), { item: "jobs", key: "list" });
  assert.deepEqual(at("#/comms/CM123"), { item: "comms", key: "letters" });
  assert.deepEqual(at("#/comms/new?kind=email"), { item: "comms", key: "letters" });
  assert.deepEqual(at("#/comms/meetings/M1"), { item: "comms", key: "meetings" });
  assert.deepEqual(at("#/comms/documents"), { item: "comms", key: "documents" });
  assert.deepEqual(at("#/comms/payments"), { item: "comms", key: "payments" });
  assert.deepEqual(at("#/comms/receipts"), { item: "comms", key: "receipts" });
  assert.deepEqual(at("#/comms/notes"), { item: "comms", key: "notes" });
  assert.deepEqual(at("#/comms/read/AAMk1"), { item: "comms", key: "mail" });
  assert.equal(itemHref("comms"), "#/comms/all");
  assert.deepEqual(at("#/plan/week"), { item: "plan", key: "week" });
  assert.deepEqual(at("#/plan/tasks"), { item: "tasks", key: "tasks" });
  assert.deepEqual(at("#/plan/tasks/board"), { item: "tasks", key: "board" });
  assert.deepEqual(at("#/plan/tasks/map"), { item: "tasks", key: "map" });
  assert.deepEqual(at("#/plan/tasks/table"), { item: "tasks", key: "tasks" });
  assert.deepEqual(at("#/plan/tasks/mindmap"), { item: "tasks", key: "map" });
  assert.deepEqual(at("#/plan/history"), { item: "tasks", key: "done" });
  assert.deepEqual(at("#/plan/overview"), { item: "reports", key: "overview" });
  assert.deepEqual(at("#/sales/fees"), { item: "reports", key: "fees" });
  assert.deepEqual(at("#/sales/lead/L1"), { item: "sales", key: "leads" });
  // practice notes sit under Reports with the Practice page, not under Tasks
  assert.deepEqual(at("#/practice/notes/n1"), { item: "reports", key: "notes" });
  // the Jobs and Tasks calendars are gone: their old addresses light Plan › Month while the page moves there
  assert.deepEqual(at("#/jobs/calendar"), { item: "plan", key: "month" });
  assert.deepEqual(at("#/plan/tasks/calendar"), { item: "plan", key: "month" });
  assert.deepEqual(at("#/aml"), { item: "compliance", key: "a-overview" });
  assert.deepEqual(at("#/compliance/audit"), { item: "compliance", key: "c-audit" });
  assert.deepEqual(at("#/clients/C1"), { item: "clients", key: "" });
  // Work and Advisory sections have their pages in the same panel
  assert.deepEqual(at("#/papers"), { item: "papers", key: "companies" });
  assert.deepEqual(at("#/papers/others"), { item: "papers", key: "others" });
  assert.deepEqual(at("#/papers/C1"), { item: "papers", key: "" });
  assert.deepEqual(at("#/cosec/filing/T1"), { item: "cosec", key: "filings" });
  assert.deepEqual(at("#/cosec/company/C1/officers"), { item: "cosec", key: "companies" });
  assert.deepEqual(at("#/taxplan"), { item: "taxplan", key: "plans" });
});
