// Document Filing (Files > Scan filing): talks to the filing server (/api/docfiling/...) with the staff member's Microsoft
// sign-in. The server keeps the rules, the review queue and the audit trail; the paired Mac agent does the reading and
// the moving. Only metadata ever comes through here: no scans, no OCR text, no folder paths on the Mac.

export type Stream = "client" | "practice" | "private";
export type DateRule = "issue_date" | "period" | "period_end" | "received_date" | "due_date" | "payment_date";

export type FilingType = {
  code: string; label: string; category: string; allowed_streams: Stream[]; date_rule: DateRule;
  filename_template: string; destination_area: string; aliases: string[]; enabled: boolean; sort_order?: number;
};
export type ClientAlias = { folder_name: string; aliases: string[]; enabled: boolean };
export type Classifier = "ollama" | "openai";
export type FilingSettings = { low_confidence_threshold: number; practice_label: string; private_label: string; ollama_model: string | null; classifier: Classifier; openai_model: string | null };
export type RootStatus = { key: string; label: string; configured: boolean; reachable: boolean };
export type FilingDevice = {
  id: string; name: string; status: "pending" | "active" | "revoked"; online: boolean; agent_version: string | null; last_seen_at: string | null;
  paired_by: string; created_at: string; pairing_expires_at: string | null;
  ollama_status: { reachable?: boolean; model?: string | null; model_available?: boolean; models?: string[] };
  cloud_allowed: boolean;
  roots: RootStatus[]; client_folders: string[];
};
export type FilingItem = {
  id: string; stream: Stream; source_name: string; source_size: number | null; scan_date: string | null; document_type_code: string | null;
  client_folder: string | null; linked_client: string | null; doc_date: string | null; doc_date_end: string | null; date_source: string | null;
  reference: string | null; destination_key: string | null; destination_area: string | null; proposed_filename: string | null; final_filename: string | null;
  confidence: number; read_by: string | null; flags: string[]; status: "needs_review" | "approved" | "moved" | "synced" | "skipped" | "failed";
  outcome_code: string | null; approved_by?: string; approved_at?: string; moved_at: string | null; sync_confirmed_at: string | null; created_at: string;
};
export type FilingOverview = {
  settings: FilingSettings; types: FilingType[]; aliases: ClientAlias[]; devices: FilingDevice[]; counts: Record<string, number>; openai_configured: boolean;
  lastJob: { id: string; status: string; error_code: string | null; found_count: number | null; created_at: string; completed_at: string | null } | null;
};
export type Preview = { proposedFilename: string; destinationKey: string | null; dateSource: string; flags: string[] };
export type AuditEvent = { id: string; at: string; action: string; actor?: string; stream?: string; prior_filename?: string; final_filename?: string; destination_key?: string; outcome?: string };

export class FilingError extends Error {
  constructor(public code: string, message: string, public status = 0) {
    super(message);
  }
}

export class DocFilingApi {
  constructor(private token: () => Promise<string>) {}

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`/api/docfiling/${path}`, {
        method,
        headers: { "X-PP-Token": await this.token(), Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new FilingError("unreachable", "Couldn't reach the app's server. Check your internet connection.");
    }
    let json: any = null;
    try { json = await res.json(); } catch { /* not JSON: filing isn't on the server yet */ }
    if (res.ok && json) return json as T;
    if (!json) throw new FilingError("no-server", "Scan filing isn't on the server yet. It arrives with the next deployment.", res.status);
    throw new FilingError(json.code || "error", json.error || "That didn't work.", res.status);
  }

  overview() { return this.call<FilingOverview>("GET", "overview"); }
  async items(status = "open") { return (await this.call<{ items: FilingItem[] }>("GET", `items?status=${encodeURIComponent(status)}`)).items; }
  async audit() { return (await this.call<{ events: AuditEvent[] }>("GET", "audit")).events; }
  saveSettings(s: Partial<FilingSettings>) { return this.call<{ settings: FilingSettings }>("POST", "settings", s); }
  addType(t: FilingType) { return this.call<{ type: FilingType }>("POST", "type-add", t); }
  saveType(t: FilingType) { return this.call<{ type: FilingType }>("POST", "type-save", t); }
  deleteType(code: string) { return this.call("POST", "type-delete", { code }); }
  orderTypes(codes: string[]) { return this.call("POST", "types-order", { codes }); }
  saveAlias(a: ClientAlias) { return this.call("POST", "alias-save", a); }
  deleteAlias(folder_name: string) { return this.call("POST", "alias-delete", { folder_name }); }
  async preview(stream: Stream, type: FilingType, sample: Record<string, string>) { return (await this.call<{ preview: Preview }>("POST", "preview", { stream, type, sample })).preview; }
  pairingCode(name: string) { return this.call<{ code: string; expires_at: string }>("POST", "pairing-code", { name }); }
  revoke(device_id: string) { return this.call("POST", "revoke", { device_id }); }
  check() { return this.call<{ job: { id: string; status: string }; reused?: boolean }>("POST", "check", {}); }
  async edit(item_id: string, edit: Record<string, string | null>) { return (await this.call<{ item: FilingItem }>("POST", "edit", { item_id, edit })).item; }
  async approve(item_id: string, approval_id: string, confirm_low_confidence: boolean) { return (await this.call<{ item: FilingItem }>("POST", "approve", { item_id, approval_id, confirm_low_confidence })).item; }
  async skip(item_id: string) { return (await this.call<{ item: FilingItem }>("POST", "skip", { item_id })).item; }
  async retry(item_id: string) { return (await this.call<{ item: FilingItem }>("POST", "retry", { item_id })).item; }
  openSource(item_id: string) { return this.call("POST", "open-source", { item_id }); }
}

export const STREAM_LABEL: Record<Stream, string> = { client: "Client", practice: "Practice", private: "Private" };
export const DATE_RULE_LABEL: Record<DateRule, string> = {
  issue_date: "Issue date", period: "Period (start to end)", period_end: "Period end", received_date: "Received date", due_date: "Due date", payment_date: "Payment date",
};
export const DATE_SOURCE_LABEL: Record<string, string> = {
  issue_date: "issue date on the letter", period: "period on the letter", period_end: "period end on the letter", received_date: "received date",
  due_date: "due date", payment_date: "payment date", scan_date: "scan date used", user: "set by you", none: "no date found",
};
export const FLAG_LABEL: Record<string, string> = {
  scan_date_used: "Scan date used", missing_date: "No date", low_confidence: "Low confidence", duplicate: "Possible duplicate",
  name_conflict: "A file with that name is already there", destination_missing: "Folder not found on the Mac", destination_incomplete: "No folder yet",
  client_not_matched: "Client not matched", type_unknown: "Type not recognised", type_not_allowed_for_stream: "Type doesn't belong to this intake", no_type_for_stream: "No type for this intake",
};
export const STATUS_LABEL: Record<FilingItem["status"], string> = {
  needs_review: "Needs review", approved: "Approved, waiting for the Mac", moved: "Moved on the Mac, sync not confirmed", synced: "Synced", skipped: "Skipped", failed: "Move failed",
};
export const OUTCOME_LABEL: Record<string, string> = {
  moved: "Moved", name_conflict: "A file with that name is already in the folder", destination_missing: "The folder isn't there on the Mac (folders are never created)",
  source_missing: "The scan is no longer in the intake folder", source_changed: "The scan changed after it was checked", path_rejected: "The path was refused",
  stream_mismatch: "Wrong root for this intake", root_not_allowed: "That root isn't allowed", root_not_configured: "That folder isn't set on the Mac",
  root_unreachable: "The Mac couldn't reach that folder", move_failed: "The move failed",
};
export const AUDIT_LABEL: Record<string, string> = {
  approved: "Approved", move: "Moved", skipped: "Skipped", retry: "Sent back to review", item_edited: "Suggestion changed", settings_changed: "Settings changed",
  type_added: "Document type added", type_changed: "Document type changed", type_deleted: "Document type deleted", alias_saved: "Client aliases changed",
  classifier_changed: "Reader for letters changed", pairing_code_created: "Pairing code created", device_paired: "Mac paired", device_revoked: "Mac revoked", device_credential_rotated: "Agent credential renewed",
};
/** Who read the letter, from the agent's engine label ("openai:gpt-4.1-mini", "ollama:llama3.1:8b", "heuristic"). */
export const readBy = (engine: string | null | undefined) => {
  const e = String(engine || "");
  if (e.startsWith("openai")) return `OpenAI${e.slice(7) ? ` (${e.slice(7)})` : ""}, via Xproflow`;
  if (e.startsWith("ollama")) return `Ollama on the Mac${e.slice(7) ? ` (${e.slice(7)})` : ""}`;
  if (e === "heuristic") return "Keyword match on the Mac";
  if (e === "none") return "No text found";
  return "Not recorded";
};
export const TEMPLATE_TOKENS = ["{date}", "{party}", "{type}", "{ref}"];
export const newType = (): FilingType => ({
  code: "", label: "", category: "General", allowed_streams: ["client"], date_rule: "issue_date", filename_template: "{date} - {party} - {type} - {ref}", destination_area: "", aliases: [], enabled: true,
});
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "never");
