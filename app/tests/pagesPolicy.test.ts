// The live site's security policy only lets scripts load from the site's own files (script-src 'self'), so a page with an
// inline script, or one that starts a script from an attribute, silently never runs it. This caught the viewport script
// that had been inline since V38.8.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const pub = join(import.meta.dirname, "..", "public");
const pages = readdirSync(pub).filter((f) => f.endsWith(".html"));

test("the live policy still allows only the site's own scripts", () => {
  const cfg = JSON.parse(readFileSync(join(pub, "staticwebapp.config.json"), "utf8"));
  assert.match(cfg.globalHeaders["Content-Security-Policy"], /script-src 'self'(;|$)/);
});

for (const page of pages) {
  const html = readFileSync(join(pub, page), "utf8");
  test(`${page} has no inline script`, () => {
    const inline = [...html.matchAll(/<script\b([^>]*)>/gi)].filter((m) => !/\bsrc=/.test(m[1]));
    assert.equal(inline.length, 0, "move the script into a file in public/ and load it with <script src>");
  });
  test(`${page} starts no script from an attribute or javascript: link`, () => {
    assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i);
    assert.doesNotMatch(html, /href\s*=\s*["']\s*javascript:/i);
  });
  test(`${page} loads scripts only from its own files`, () => {
    for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) assert.match(m[1], /^\/(?!\/)/, `external script: ${m[1]}`);
  });
}
