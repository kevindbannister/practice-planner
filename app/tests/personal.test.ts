import { test } from "node:test";
import assert from "node:assert/strict";
import { ageOn, connections, personalNotes, readSources } from "../src/lib/personal.ts";

test("age and notes from personal details", () => {
  assert.equal(ageOn("1960-12-10", "2026-12-04"), 65);
  assert.equal(ageOn("1960-12-01", "2026-12-04"), 66);
  assert.equal(ageOn("", "2026-12-04"), null);
  const notes = personalNotes({ ChildBenefit: "yes", StudentLoan: "plan2", DateOfBirth: "1950-01-01", MaritalStatus: "married" }, "2026-12-04");
  assert.equal(notes.length, 4);
  assert.deepEqual(readSources('["property","dividends"]'), ["property", "dividends"]);
  assert.deepEqual(readSources("property, dividends"), ["property", "dividends"]);
});

test("connected clients: directors both ways, spouse both ways, groups", () => {
  const clients = [{ Key: "CO" }, { Key: "P1", SpouseClientKey: "P2" }, { Key: "P2" }, { Key: "P3" }];
  const d = {
    clients,
    cosecOfficers: [{ ClientKey: "CO", PersonClientKey: "P1", Status: "current", Role: "director" }, { ClientKey: "CO", PersonClientKey: "P3", Status: "resigned" }],
    cosecPscs: [{ ClientKey: "CO", PersonClientKey: "P1", Status: "current" }],
    members: [{ GroupKey: "G", MemberKey: "P2" }, { GroupKey: "G", MemberKey: "P3" }],
  };
  assert.deepEqual(connections("CO", d), [{ clientKey: "P1", relation: "Director, Person with significant control" }]);
  assert.deepEqual(connections("P1", d), [{ clientKey: "CO", relation: "Director of, Has significant control of" }, { clientKey: "P2", relation: "Spouse or partner" }]);
  assert.deepEqual(connections("P2", d), [{ clientKey: "P1", relation: "Spouse or partner" }, { clientKey: "P3", relation: "Same group" }]);
});
