// Directors, secretaries and people with significant control are often clients in their own right. This finds a person's own client
// record so their name can link to it: the record they were linked to in Co Sec, or else the one individual client with the same name.
import { Row } from "./schema";

const TITLES = new Set(["mr", "mrs", "ms", "miss", "mx", "dr", "sir", "dame", "prof", "lord", "lady", "rev"]);
/** "Mr John Andrew SMITH" and "SMITH, John" both read as ["john", "smith"]: first and last names only, without titles or case. */
export function nameKey(name: string): string {
  let s = String(name || "").trim();
  const comma = s.match(/^([^,]+),\s*(.+)$/);
  if (comma) s = `${comma[2]} ${comma[1]}`; // Companies House: "SURNAME, First names"
  const words = s.toLowerCase().replace(/[^a-z' -]/g, " ").split(/\s+/).map((w) => w.replace(/^'+|'+$/g, "")).filter((w) => w && !TITLES.has(w.replace(/\./g, "")));
  return words.length >= 2 ? `${words[0]} ${words[words.length - 1]}` : words.join(" ");
}

/** The client key of a person's own record, or "" when there isn't exactly one. Corporate officers aren't matched by name. */
export function personClient(row: Row, name: string, clients: Row[]): string {
  const linked = String(row.PersonClientKey || "");
  if (linked && clients.some((c) => c.Key === linked)) return linked;
  if (String(row.Kind || "") === "corporate") return "";
  const k = nameKey(name);
  if (!k.includes(" ")) return "";
  const hits = clients.filter((c) => c.Kind === "Individual" && c.Status !== "Archived" && c.Archived !== true && nameKey(String(c.Title || "")) === k);
  return hits.length === 1 ? String(hits[0].Key) : "";
}
