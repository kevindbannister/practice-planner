import test from "node:test";
import assert from "node:assert/strict";
import { clientMenu, clientTools } from "../src/ui/ClientMenu";

const counts = { jobs: 0, tasks: 0, letters: 0, meetings: 0, owing: 0 };
const s = (key: string, clientKey: string, name: string, status = "active") => ({ key, clientKey, name, status });

test("a company gets Advisory and Tax planning, and Payroll only with a scheme, opening that scheme", () => {
  const ltd: any = { Key: "C1", Title: "Acme Ltd", Kind: "Ltd", CompanyNumber: "01234567" };
  assert.deepEqual(clientTools(ltd, []).map((t) => t.label), ["Advisory", "Tax planning"]);
  const t = clientTools(ltd, [s("S2", "C1", "Weekly"), s("S1", "C1", "Monthly"), s("S9", "C2", "Other"), s("S3", "C1", "Aardvark", "removed")]);
  assert.deepEqual(t.map((x) => x.label), ["Advisory", "Tax planning", "Payroll"]);
  assert.match(t[2].to, /payroll\/S1$/);
});

test("an individual gets a Tax return instead of Tax planning; tools sit under Work", () => {
  const ind: any = { Key: "C3", Title: "Jo Bright", Kind: "Individual" };
  const tools = clientTools(ind, []);
  assert.deepEqual(tools.map((t) => t.label), ["Advisory", "Tax return"]);
  const work = clientMenu(ind, counts, undefined, { tools }).find((x) => x.label === "Work")!;
  assert.deepEqual(work.items.map((i) => i.label), ["Jobs & tasks", "Advisory", "Tax return"]);
});
