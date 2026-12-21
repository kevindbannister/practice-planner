import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHome } from "../src/portal/homeContent";
import { cs01ByClient } from "../src/lib/cosec";

test("home content: headings, bullets, paragraphs, news newest first", () => {
  const b = parseHome("## Opening hours\nWe are open\nMon to Fri.\n\n- Tax returns due 31 January\n- See https://www.gov.uk/x.\nNews 2026-11-01: Older\nNews 2026-12-01: Newer");
  assert.deepEqual(b.map((x) => x.kind), ["heading", "para", "list", "news"]);
  assert.deepEqual(b[1], { kind: "para", parts: [{ text: "We are open Mon to Fri." }] });
  const list = b[2] as { kind: "list"; items: { text: string; href?: string }[][] };
  assert.equal(list.items[1][1].href, "https://www.gov.uk/x");
  const news = b[3] as { kind: "news"; items: { date: string }[] };
  assert.deepEqual(news.items.map((n) => n.date), ["2026-12-01", "2026-11-01"]);
});

test("home content never makes links from anything but https", () => {
  const b = parseHome("<script>x</script> javascript:alert(1) http://a.b");
  assert.deepEqual(b, [{ kind: "para", parts: [{ text: "<script>x</script> javascript:alert(1) http://a.b" }] }]);
});

test("CS01 filed by the client", () => {
  assert.equal(cs01ByClient({ CS01ByClient: "yes" }), true);
  assert.equal(cs01ByClient({ CS01ByClient: "" }), false);
  assert.equal(cs01ByClient(undefined), false);
});
