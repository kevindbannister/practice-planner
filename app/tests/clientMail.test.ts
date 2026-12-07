// Email: one list of every email from a client, whichever folder it's in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MailFolder, fetchClientMail, pickClientMail, skippedFolders } from "../src/lib/mailbox";

const folders: MailFolder[] = [
  { id: "in", name: "Inbox", total: 0, unread: 0, depth: 0 },
  { id: "acme", name: "Acme", total: 0, unread: 0, depth: 1, parentId: "in" },
  { id: "sent", name: "Sent Items", total: 0, unread: 0, depth: 0 },
  { id: "drafts", name: "Drafts", total: 0, unread: 0, depth: 0 },
  { id: "del", name: "Deleted Items", total: 0, unread: 0, depth: 0 },
  { id: "delsub", name: "Old", total: 0, unread: 0, depth: 1, parentId: "del" },
  { id: "junk", name: "Junk Email", total: 0, unread: 0, depth: 0 },
  { id: "arch", name: "Archive", total: 0, unread: 0, depth: 0 },
];
const msg = (id: string, folder: string, address: string, at = "2026-12-01T10:00:00Z") => ({ id, parentFolderId: folder, subject: id, from: { emailAddress: { name: address, address } }, toRecipients: [], receivedDateTime: at });
const fromClient = (m: { address: string }) => m.address.endsWith("@acme.example");

test("leaves out what you wrote, deleted and junk, but keeps archived and filed mail", () => {
  const skip = skippedFolders(folders);
  assert.deepEqual([...skip].sort(), ["del", "delsub", "drafts", "junk", "sent"]);
  const picked = pickClientMail([msg("a", "in", "sarah@acme.example"), msg("b", "acme", "bob@acme.example"), msg("c", "arch", "sarah@acme.example"), msg("d", "sent", "sarah@acme.example"), msg("e", "delsub", "sarah@acme.example"), msg("f", "junk", "x@acme.example"), msg("g", "in", "news@shop.example")], skip, fromClient);
  assert.deepEqual(picked.map((m) => [m.id, m.folderId]), [["a", "in"], ["b", "acme"], ["c", "arch"]]);
});

test("reads the mailbox page by page until it has enough or has looked far enough", async () => {
  const pages: Record<string, any> = {};
  for (let p = 0; p < 8; p++) {
    pages[p === 0 ? "first" : `p${p}`] = { value: Array.from({ length: 100 }, (_, i) => msg(`m${p}-${i}`, "in", i % 25 === 0 ? "sarah@acme.example" : "news@shop.example")), "@odata.nextLink": p < 7 ? `p${p + 1}` : undefined };
  }
  const gets: string[] = [];
  const graph = { get: async (url: string) => { gets.push(url); return url.startsWith("/me/messages?") ? pages.first : pages[url]; } } as any;
  const skip = skippedFolders(folders);
  const one = await fetchClientMail(graph, skip, fromClient, undefined, 6, 500);
  assert.equal(one.items.length, 8); // whole pages are kept: 4 a page, stopped once 6 were found
  assert.equal(one.scanned, 200);
  assert.equal(one.next, "p2");
  assert.match(gets[0], /^\/me\/messages\?.*orderby=receivedDateTime\+desc.*parentFolderId/);
  const far = await fetchClientMail({ get: async (u: string) => (u.startsWith("/me/messages?") ? pages.first : pages[u]) } as any, skip, () => false, undefined, 50, 300);
  assert.equal(far.items.length, 0);
  assert.equal(far.scanned, 300); // stops looking after the limit, and can carry on from there
  assert.equal(far.next, "p3");
});
