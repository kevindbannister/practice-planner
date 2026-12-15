import { test } from "node:test";
import assert from "node:assert/strict";
import { nameKey, personClient } from "../src/lib/personLinks";

const clients = [
  { Key: "C1", Title: "Jane Smith", Kind: "Individual" },
  { Key: "C2", Title: "Acme Ltd", Kind: "Ltd" },
  { Key: "C3", Title: "Tom Brown", Kind: "Individual" },
  { Key: "C4", Title: "Tom Brown", Kind: "Individual" },
  { Key: "C5", Title: "Old Client", Kind: "Individual", Status: "Archived" },
];

test("names are compared by first and last name, without titles or case", () => {
  assert.equal(nameKey("Mrs Jane Anne SMITH"), "jane smith");
  assert.equal(nameKey("SMITH, Jane Anne"), "jane smith");
  assert.equal(nameKey("Dr. Jane Smith"), "jane smith");
  assert.equal(nameKey("O'Neil, Sean"), "sean o'neil");
  assert.equal(nameKey("Cher"), "cher");
});

test("a person's own client page: the linked one first, else one exact match", () => {
  assert.equal(personClient({ PersonClientKey: "C3" }, "Anyone", clients), "C3", "the Co Sec link wins");
  assert.equal(personClient({ PersonClientKey: "gone" }, "Ms Jane SMITH", clients), "C1", "a broken link falls back to the name");
  assert.equal(personClient({}, "Tom Brown", clients), "", "two clients with the name: no guess");
  assert.equal(personClient({}, "Old Client", clients), "", "archived clients aren't matched");
  assert.equal(personClient({ Kind: "corporate" }, "Acme Ltd", clients), "", "companies aren't matched by name");
  assert.equal(personClient({}, "Jane", clients), "", "a single name isn't enough");
});
