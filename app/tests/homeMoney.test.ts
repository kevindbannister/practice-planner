import test from "node:test";
import assert from "node:assert/strict";
import { gbp0, owedOver, readOwed, unbilled } from "../src/lib/homeMoney.ts";

const today = "2026-12-21";

test("work not yet billed is the agreed charges not invoiced, with the old ones picked out", () => {
  const charges = [
    { Key: "A", Status: "agreed", Amount: 500, AgreedOn: "2026-09-01" },
    { Key: "B", Status: "agreed", Amount: 250.5, AgreedOn: "2026-12-01" },
    { Key: "C", Status: "proposed", Amount: 900, AgreedOn: "2026-01-01" },
    { Key: "D", Status: "agreed", Amount: 300, AgreedOn: "2026-01-01", BillId: "x", BillStatus: "unpaid" },
    { Key: "E", Status: "agreed", Amount: 100, AgreedOn: "2026-01-01", BillId: "y", BillStatus: "void" },
  ];
  assert.deepEqual(unbilled(charges, today), { total: 850.5, count: 3, oldTotal: 600 });
  assert.deepEqual(unbilled([], today), { total: 0, count: 0, oldTotal: 0 });
});

test("owed over 60 days counts balances more than 60 days past due, and the clients owing", () => {
  const s = owedOver([
    { due: "2026-10-01", balance: 400, clientKey: "C1" },
    { due: "2026-09-01", balance: 140, clientKey: "C1" },
    { due: "2026-08-01", balance: 600, clientKey: "C2" },
    { due: "2026-10-22", balance: 999, clientKey: "C3" }, // exactly 60 days
    { due: "2026-06-01", balance: 0, clientKey: "C4" },
  ], today, "2026-12-21T09:00:00Z");
  assert.deepEqual(s, { at: "2026-12-21T09:00:00Z", total: 1140, clients: 2 });
});

test("a saved summary is read safely", () => {
  assert.deepEqual(readOwed({ at: "2026-12-21T09:00:00Z", total: 1140, clients: 2 }), { at: "2026-12-21T09:00:00Z", total: 1140, clients: 2 });
  assert.equal(readOwed(null), undefined);
  assert.equal(readOwed({ at: "nope", total: 1, clients: 1 }), undefined);
  assert.equal(readOwed({ at: "2026-12-21T09:00:00Z", total: "x", clients: 1 }), undefined);
  assert.equal(gbp0(3180.4), "£3,180");
});
