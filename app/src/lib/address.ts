// Finding a UK address from its postcode. The app's server looks the postcode up (the paid service's key stays there);
// in the demo a made-up street stands in. An address is kept on the client record as one line: "10 High Street, Town, AB1 2CD".
import { getAccessToken } from "./auth";

export type FoundAddress = { id: string; lines: string[]; town: string; postcode: string; address: string };
export type Lookup = { postcode: string; addresses: FoundAddress[] };

export class AddressError extends Error {
  constructor(public code: string, message: string, public postcode = "") { super(message); }
}

const POSTCODE = /^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/;
/** "sw1a1aa" -> "SW1A 1AA", or "" if it isn't shaped like a UK postcode. */
export function normalisePostcode(raw: string): string {
  const m = POSTCODE.exec(String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, ""));
  return m ? `${m[1]} ${m[2]}` : "";
}

/** The postcode at the end of an address already on the record, to start the finder from. */
export function postcodeIn(address: string): string {
  const m = /([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\s*(,?\s*(UK|United Kingdom|England|Scotland|Wales|Northern Ireland))?\s*$/i.exec(String(address || "").trim());
  return m ? normalisePostcode(m[1]) : "";
}

/** The postcode put on the end of a typed address, unless it's already there. */
export function withPostcode(address: string, postcode: string): string {
  const a = address.trim().replace(/[,\s]+$/, "");
  if (!postcode || postcodeIn(a) === postcode) return a;
  return a ? `${a}, ${postcode}` : postcode;
}

export interface AddressApi { find(postcode: string, signal?: AbortSignal): Promise<Lookup> }

export class HttpAddress implements AddressApi {
  async find(postcode: string, signal?: AbortSignal): Promise<Lookup> {
    const pc = normalisePostcode(postcode);
    if (!pc) throw new AddressError("bad-postcode", "That doesn't look like a UK postcode.");
    let res: Response;
    try {
      res = await fetch(`/api/address/${encodeURIComponent(pc.replace(" ", ""))}`, { headers: { "X-PP-Token": await getAccessToken(), Accept: "application/json" }, signal });
    } catch (e) {
      if (signal?.aborted) throw new AddressError("cancelled", "Cancelled.");
      throw new AddressError("unreachable", "Couldn't reach the app's server. Check your connection, or type the address in.");
    }
    let body: any = null;
    try { body = await res.json(); } catch { /* the finder isn't on the server yet */ }
    if (res.ok && body && Array.isArray(body.addresses)) return body as Lookup;
    if (!body || !body.error) throw new AddressError("not-configured", "The address finder isn't on the server yet, so type the address in.", pc);
    throw new AddressError(body.error, body.message || "The address lookup didn't work. Type the address in.", body.postcode || pc);
  }
}

/** The demo's stand-in: a few made-up addresses for any postcode, so the finder can be tried without the paid service. */
export class FakeAddress implements AddressApi {
  async find(postcode: string): Promise<Lookup> {
    const pc = normalisePostcode(postcode);
    if (!pc) throw new AddressError("bad-postcode", "That doesn't look like a UK postcode.");
    await new Promise((r) => setTimeout(r, 250));
    if (pc.startsWith("ZZ")) throw new AddressError("not-found", `No addresses found for ${pc}. Check the postcode, or type the address in.`, pc);
    const town = "Demotown";
    const make = (lines: string[], i: number): FoundAddress => ({ id: `demo-${i}`, lines, town, postcode: pc, address: [...lines, town, pc].join(", ") });
    return { postcode: pc, addresses: [["1 Example Street"], ["2 Example Street"], ["Flat A", "3 Example Street"], ["Flat B", "3 Example Street"], ["Example Bakery Ltd", "4 Example Street"], ["The Old Forge", "Example Street"]].map(make) };
  }
}

declare const __DEMO__: boolean;
let api: AddressApi | null = null;
export const addressApi = (): AddressApi => (api ||= typeof __DEMO__ !== "undefined" && __DEMO__ ? new FakeAddress() : new HttpAddress());
