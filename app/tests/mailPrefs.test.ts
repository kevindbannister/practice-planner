import { test } from "node:test";
import assert from "node:assert/strict";
import { dayLabel, defaultMailPrefs, folderIcon, hiddenByParent, hideHousekeeping, initials, mailKey, readMailPrefs, setFolderShown, startFolder, tidyHidden, visibleFolders } from "../src/lib/mailPrefs";
import { MailFolder } from "../src/lib/mailbox";

const F = (id: string, name: string, depth = 0, parentId?: string): MailFolder => ({ id, name, total: 3, unread: 1, depth, parentId });
const folders = [F("in", "Inbox"), F("dr", "Drafts"), F("se", "Sent Items"), F("ar", "Archive"), F("c25", "Clients 2025", 1, "ar"), F("de", "Deleted Items"), F("ju", "Junk Email"), F("re", "Receipts")];

test("mail settings: read safely, keyed per person", () => {
  assert.equal(mailKey(" Kev@Firm.co.uk "), "mail:kev@firm.co.uk");
  assert.deepEqual(readMailPrefs(null), defaultMailPrefs());
  assert.deepEqual(readMailPrefs({ hidden: ["a", "a", 3, ""], counts: "no", start: "clients", preview: false }), { hidden: ["a"], clientsView: true, counts: true, preview: false, start: "clients" });
});

test("mail settings: hidden folders and their sub-folders leave the list", () => {
  const p = setFolderShown(defaultMailPrefs(), "ar", false);
  assert.ok(hiddenByParent(folders, "c25", new Set(p.hidden)));
  assert.deepEqual(visibleFolders(folders, p).map((f) => f.id), ["in", "dr", "se", "de", "ju", "re"]);
  assert.deepEqual(setFolderShown(p, "ar", true).hidden, []);
  // never empty: the Inbox stays
  assert.deepEqual(visibleFolders(folders, { ...p, hidden: folders.map((f) => f.id) }).map((f) => f.id), ["in"]);
});

test("mail settings: hide housekeeping, tidy, and where to start", () => {
  const p = hideHousekeeping(defaultMailPrefs(), folders);
  assert.deepEqual(p.hidden.sort(), ["ar", "de", "ju"]);
  assert.deepEqual(tidyHidden({ ...p, hidden: ["ar", "gone"] }, folders).hidden, ["ar"]);
  const same = { ...p };
  assert.equal(tidyHidden(same, folders), same);
  assert.equal(startFolder(folders, defaultMailPrefs(), "CV"), "in");
  assert.equal(startFolder(folders, { ...defaultMailPrefs(), start: "clients" }, "CV"), "CV");
  assert.equal(startFolder(folders, { ...defaultMailPrefs(), start: "clients", clientsView: false }, "CV"), "in");
  assert.equal(startFolder(folders, { ...defaultMailPrefs(), hidden: ["in"] }, "CV"), "dr");
  assert.equal(startFolder(folders, defaultMailPrefs(), "CV", true), "CV");
});

test("mail list: icons, day groups and initials", () => {
  assert.equal(folderIcon("Inbox"), "mail");
  assert.equal(folderIcon("Sent Items"), "right");
  assert.equal(folderIcon("Junk E-mail"), "alert");
  assert.equal(folderIcon("Receipts"), "folder");
  const now = new Date(2026, 11, 11, 15);
  assert.equal(dayLabel(new Date(2026, 11, 11, 9).toISOString(), now), "Today");
  assert.equal(dayLabel(new Date(2026, 11, 10, 9).toISOString(), now), "Yesterday");
  assert.equal(dayLabel(new Date(2026, 11, 8, 9).toISOString(), now), "Tuesday");
  assert.equal(dayLabel(new Date(2026, 10, 2, 9).toISOString(), now), "2 November");
  assert.equal(dayLabel(new Date(2025, 10, 2, 9).toISOString(), now), "2 November 2025");
  assert.equal(dayLabel("nope", now), "Older");
  assert.equal(initials("Jo Bright"), "JB");
  assert.equal(initials("priya.nair@orchard.example"), "PN");
  assert.equal(initials("Sam"), "SA");
  assert.equal(initials(""), "?");
});

test("mail folders: fold sub-folders away and keep their unread in view", async () => {
  const { parentIds, unfolded, unreadWithin } = await import("../src/lib/mailPrefs");
  const fs = [F("in", "Inbox"), F("ar", "Archive"), F("c25", "Clients 2025", 1, "ar"), F("q1", "Q1", 2, "c25"), F("re", "Receipts")];
  assert.deepEqual([...parentIds(fs)].sort(), ["ar", "c25"]);
  assert.deepEqual(unfolded(fs, new Set(["ar"])).map((f) => f.id), ["in", "ar", "re"]);
  assert.deepEqual(unfolded(fs, new Set(["c25"])).map((f) => f.id), ["in", "ar", "c25", "re"]);
  assert.equal(unreadWithin(fs, "ar"), 3);
  assert.equal(unreadWithin(fs, "in"), 1);
});
