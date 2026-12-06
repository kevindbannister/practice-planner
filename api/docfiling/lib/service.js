// Document Filing, the server side. Everything here works on a store already bound to the practice
// (see api/portal/lib/store.js), so one practice can never read or change another's records.
//
// What is kept: the filing rules (settings, document types, client aliases), paired Mac agents (hashed
// credentials only), check/open jobs, one record per scanned document (metadata only) and an append-only
// audit trail. Scan bytes, OCR text and the Mac's folder paths are never sent here.

const { newId } = require("../../portal/lib/store.js");
const { SEED_TYPES } = require("./taxonomy.js");
const { proposeFiling, STREAMS, isIsoDate, sanitizeSegment, DEFAULT_TEMPLATE } = require("./naming.js");
const v = require("./validation.js");

const C = { config: "filingConfig", devices: "filingDevices", jobs: "filingJobs", items: "filingItems", audit: "filingAudit" };
const CONFIG_ID = "config";
const DEFAULT_SETTINGS = { low_confidence_threshold: 0.75, practice_label: "Practice", private_label: "Personal", ollama_model: null, classifier: "ollama", openai_model: null };
const OPEN = ["needs_review", "approved", "failed"];
const DATE_KEYS = ["issue_date", "period_start", "period_end", "received_date", "due_date", "payment_date"];
const MOVE_OUTCOMES = ["moved", "name_conflict", "destination_missing", "source_missing", "source_changed", "path_rejected", "stream_mismatch", "root_not_allowed", "root_not_configured", "root_unreachable", "move_failed"];
const MAX_ITEMS = 200;

class FilingError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code, message) => { throw new FilingError(status, code, message); };

const seedTypes = () => SEED_TYPES.map((t, i) => ({ ...t, filename_template: DEFAULT_TEMPLATE, enabled: true, sort_order: (i + 1) * 10 }));
const publicDevice = (d, now) => ({
  id: d.id, name: d.name, status: d.status, online: v.isOnline(d, now), agent_version: d.agent_version || null, last_seen_at: d.last_seen_at || null,
  paired_by: d.paired_by || "", created_at: d.created_at, pairing_expires_at: d.status === "pending" ? d.pairing_expires_at : null,
  ollama_status: d.ollama_status || {}, cloud_allowed: d.cloud_allowed !== false, roots: d.roots || [], client_folders: d.client_folders || [],
});
const publicItem = (i) => { const { extraction, approval_id, content_sha256, practiceId, rev, ...rest } = i; return { ...rest, read_by: (extraction && extraction.engine) || null }; };

function sanitizeExtraction(raw) {
  const ex = raw && typeof raw === "object" ? raw : {};
  const dates = {};
  for (const k of DATE_KEYS) if (isIsoDate(ex.dates && ex.dates[k])) dates[k] = ex.dates[k];
  const confidence = Number(ex.confidence);
  return {
    typeCode: /^[a-z][a-z0-9_]{1,47}$/.test(String(ex.typeCode || "")) ? ex.typeCode : null,
    clientCandidates: v.cleanList(ex.clientCandidates, 5, 100),
    dates,
    reference: sanitizeSegment(ex.reference, 60),
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
    engine: /^(openai|ollama|heuristic|none)(:[A-Za-z0-9._:/-]{0,60})?$/.test(String(ex.engine || "")) ? String(ex.engine) : null,
    ocr: ["text_layer", "ocr", "unavailable"].includes(ex.ocr) ? ex.ocr : "unavailable",
  };
}

/** One document the agent reports. A bare file name only: no folders, no traversal, no contents. */
function sanitizeReportedItem(raw) {
  const r = raw || {};
  if (!STREAMS.includes(r.stream)) return null;
  const name = String(r.source_name || "");
  // eslint-disable-next-line no-control-regex -- deliberately rejecting control characters
  if (!name || name.length > 255 || /[\\/\u0000]/.test(name) || name === "." || name === ".." || name.startsWith(".")) return null;
  if (!/^[0-9a-f]{64}$/.test(String(r.sha256 || ""))) return null;
  return {
    stream: r.stream, source_name: name,
    source_size: Number.isFinite(Number(r.size)) ? Math.max(0, Math.floor(Number(r.size))) : null,
    scan_date: isIsoDate(r.scan_date) ? r.scan_date : null,
    content_sha256: r.sha256, extraction: sanitizeExtraction(r.extraction),
  };
}

/**
 * @param store  a practice-bound store (bind(raw, practiceId))
 * @param deps   { now, plannerClients?: () => Promise<{Title, OneDriveFolder}[]> }
 */
function createFiling(store, { now = () => Date.now(), plannerClients } = {}) {
  const iso = () => new Date(now()).toISOString();
  const audit = (e) => store.insert(C.audit, { id: newId("fa_"), at: iso(), ...e }).catch(() => {});

  async function config() {
    const doc = await store.get(C.config, CONFIG_ID);
    if (doc) return { settings: { ...DEFAULT_SETTINGS, ...(doc.settings || {}) }, types: doc.types || seedTypes(), aliases: doc.aliases || [], rev: doc.rev };
    return { settings: { ...DEFAULT_SETTINGS }, types: seedTypes(), aliases: [], rev: 0 };
  }
  async function saveConfig(patch, expectedRev) {
    const cur = await config();
    const next = { settings: cur.settings, types: cur.types, aliases: cur.aliases, ...patch };
    if (!cur.rev) return store.insert(C.config, { id: CONFIG_ID, ...next });
    return store.update(C.config, CONFIG_ID, next, expectedRev ?? cur.rev);
  }

  // Aliases for matching: the ones set by hand, plus each planner client whose linked OneDrive folder is a local client folder.
  async function matchAliases(cfg, clientFolders) {
    const out = [...cfg.aliases];
    if (!plannerClients) return out;
    let rows = [];
    try { rows = await plannerClients(); } catch { rows = []; }
    const folders = new Set(clientFolders || []);
    for (const c of rows) {
      const last = String(c.OneDriveFolder || "").replace(/\/+$/, "").split("/").pop();
      if (last && folders.has(last) && c.Title && c.Title !== last) out.push({ folder_name: last, aliases: [String(c.Title)], enabled: true });
    }
    return out;
  }

  async function devices() { return store.list(C.devices); }
  async function deviceOf(id) { return id ? store.get(C.devices, id) : null; }

  async function repropose(item, overrides = {}) {
    const cfg = await config();
    const dev = await deviceOf(item.device_id);
    const clientFolders = (dev && dev.client_folders) || [];
    const ex = item.extraction || {};
    const dates = { ...(ex.dates || {}) };
    const typeCode = overrides.document_type_code || item.document_type_code || ex.typeCode;
    const t = cfg.types.find((x) => x.code === typeCode);
    const rule = t ? t.date_rule : "issue_date";
    if (overrides.doc_date !== undefined) {
      if (rule === "period") { dates.period_start = overrides.doc_date; dates.period_end = overrides.doc_date_end || overrides.doc_date; } else dates[rule] = overrides.doc_date;
    }
    const aliases = await matchAliases(cfg, clientFolders);
    const p = proposeFiling({
      stream: item.stream, sourceName: item.source_name, scanDate: item.scan_date,
      extraction: {
        ...ex, typeCode, dates,
        clientCandidates: overrides.client_folder ? [overrides.client_folder] : ex.clientCandidates,
        reference: overrides.reference !== undefined ? overrides.reference : item.reference ?? ex.reference,
        // a reviewer's edit confirms what they changed
        confidence: Object.keys(overrides).length ? Math.max(Number(ex.confidence) || 0, 0.9) : ex.confidence,
      },
    }, { ...cfg, clientFolders, aliases: overrides.client_folder ? [{ folder_name: overrides.client_folder, aliases: [] }, ...aliases] : aliases });
    return p;
  }
  const columns = (p) => ({
    document_type_code: p.documentTypeCode, client_folder: p.clientFolder, linked_client: p.linkedClient, doc_date: p.date, doc_date_end: p.dateEnd,
    date_source: p.dateSource, destination_key: p.destinationKey, destination_area: p.destinationArea, proposed_filename: p.proposedFilename,
    final_filename: p.proposedFilename, confidence: p.confidence, flags: p.flags,
  });

  async function item(id) {
    const it = id ? await store.get(C.items, String(id)) : null;
    if (!it) fail(404, "not_found", "That document isn't in the filing queue.");
    return it;
  }

  return {
    C,
    config,

    // ---------- staff ----------
    async overview() {
      const [cfg, devs, items, jobs] = await Promise.all([config(), devices(), store.list(C.items), store.list(C.jobs)]);
      const counts = {};
      for (const i of items) counts[i.status] = (counts[i.status] || 0) + 1;
      const last = jobs.filter((j) => j.kind === "check_folders").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
      return {
        settings: cfg.settings, types: cfg.types, aliases: cfg.aliases,
        devices: devs.filter((d) => d.status !== "revoked").map((d) => publicDevice(d, now())),
        counts, lastJob: last && { id: last.id, status: last.status, error_code: last.error_code || null, found_count: last.found_count ?? null, created_at: last.created_at, completed_at: last.completed_at || null },
      };
    },

    async saveSettings(input, actor) {
      const { value, errors } = v.validateSettingsInput(input);
      if (errors.length) fail(400, "invalid_settings", `Check: ${errors.join(", ")}.`);
      const cfg = await config();
      await saveConfig({ settings: { ...cfg.settings, ...value } }, cfg.rev);
      await audit({ action: "settings_changed", actor, outcome: "ok" });
      if (value.classifier && value.classifier !== cfg.settings.classifier) await audit({ action: "classifier_changed", actor, outcome: value.classifier });
      return (await config()).settings;
    },

    async saveType(input, isNew, actor) {
      const { value, errors } = v.validateTypeInput(input || {});
      if (errors.length) fail(400, "invalid_type", `Check: ${errors.join(", ")}.`);
      const cfg = await config();
      const existing = cfg.types.find((t) => t.code === value.code);
      if (isNew && existing) fail(409, "code_exists", "A document type with that code already exists.");
      if (!isNew && !existing) fail(404, "not_found", "That document type wasn't found.");
      const enabled = input.enabled !== false;
      const types = isNew
        ? [...cfg.types, { ...value, enabled, sort_order: Math.max(0, ...cfg.types.map((t) => t.sort_order || 0)) + 10 }]
        : cfg.types.map((t) => (t.code === value.code ? { ...t, ...value, enabled } : t));
      await saveConfig({ types }, cfg.rev);
      await audit({ action: isNew ? "type_added" : "type_changed", actor, outcome: value.code });
      return types.find((t) => t.code === value.code);
    },
    async deleteType(code, actor) {
      const cfg = await config();
      await saveConfig({ types: cfg.types.filter((t) => t.code !== code) }, cfg.rev);
      await audit({ action: "type_deleted", actor, outcome: String(code).slice(0, 48) });
    },
    async reorderTypes(codes) {
      const cfg = await config();
      const order = (Array.isArray(codes) ? codes : []).map(String);
      const pos = (t) => { const i = order.indexOf(t.code); return i < 0 ? order.length + (t.sort_order || 0) : i; };
      const types = [...cfg.types].sort((a, b) => pos(a) - pos(b)).map((t, i) => ({ ...t, sort_order: (i + 1) * 10 }));
      await saveConfig({ types }, cfg.rev);
      return types;
    },

    async saveAlias(input, actor) {
      const { value, errors } = v.validateAliasInput(input);
      if (errors.length) fail(400, "invalid_alias", "A client folder name is needed.");
      const cfg = await config();
      const aliases = cfg.aliases.some((a) => a.folder_name === value.folder_name)
        ? cfg.aliases.map((a) => (a.folder_name === value.folder_name ? value : a))
        : [...cfg.aliases, value].sort((a, b) => a.folder_name.localeCompare(b.folder_name));
      await saveConfig({ aliases }, cfg.rev);
      await audit({ action: "alias_saved", actor, outcome: "ok" });
      return value;
    },
    async deleteAlias(folder) {
      const cfg = await config();
      await saveConfig({ aliases: cfg.aliases.filter((a) => a.folder_name !== folder) }, cfg.rev);
    },

    /** What a type would produce for sample data. Nothing is saved. */
    async preview(body) {
      const b = body || {};
      if (!STREAMS.includes(b.stream)) fail(400, "invalid_stream", "Choose an intake.");
      const cfg = await config();
      let types = cfg.types;
      if (b.type) {
        const { value, errors } = v.validateTypeInput(b.type);
        if (errors.length) fail(400, "invalid_type", `Check: ${errors.join(", ")}.`);
        types = [{ ...value, enabled: true }, ...types.filter((t) => t.code !== value.code)];
      }
      const s = b.sample || {};
      const d = (x) => (isIsoDate(x) ? x : undefined);
      return proposeFiling({
        stream: b.stream, sourceName: "scan.pdf", scanDate: d(s.scan_date) || iso().slice(0, 10),
        extraction: {
          typeCode: b.type ? b.type.code : b.type_code, clientCandidates: s.client ? [s.client] : [], reference: s.reference, confidence: 1,
          dates: { issue_date: d(s.issue_date), period_start: d(s.period_start), period_end: d(s.period_end), received_date: d(s.issue_date), due_date: d(s.issue_date), payment_date: d(s.issue_date) },
        },
      }, { ...cfg, types, clientFolders: [], aliases: s.client ? [{ folder_name: String(s.client), aliases: [] }] : [] });
    },

    async pairingCode(name, actor) {
      for (const d of await devices()) if (d.status === "pending") await store.remove(C.devices, d.id);
      const code = v.generatePairingCode();
      const expires = new Date(now() + v.PAIRING_TTL_MS).toISOString();
      const dev = await store.insert(C.devices, {
        id: newId("dev_"), name: sanitizeSegment(name, 60) || "Mac filing agent", status: "pending", paired_by: actor, created_at: iso(),
        pairing_code_hash: v.hashSecret(v.normalisePairingCode(code)), pairing_expires_at: expires,
      });
      await audit({ action: "pairing_code_created", actor, device_id: dev.id, outcome: "ok" });
      return { code, expires_at: expires, device_id: dev.id };
    },
    async revokeDevice(id, actor) {
      const d = await deviceOf(id);
      if (!d) fail(404, "not_found", "That agent wasn't found.");
      await store.update(C.devices, d.id, { status: "revoked", credential_hash: null, pairing_code_hash: null, revoked_at: iso() });
      for (const j of await store.list(C.jobs)) if (j.device_id === d.id && ["queued", "claimed"].includes(j.status)) await store.update(C.jobs, j.id, { status: "cancelled" });
      await audit({ action: "device_revoked", actor, device_id: d.id, outcome: "ok" });
    },

    async check(deviceId, actor) {
      const active = (await devices()).filter((d) => d.status === "active");
      const dev = active.find((d) => d.id === deviceId) || active.find((d) => v.isOnline(d, now())) || active[0];
      if (!dev) fail(409, "no_paired_agent", "No Mac agent is paired yet. Pair one under Agent & settings.");
      if (!v.isOnline(dev, now())) fail(409, "agent_offline", "The Mac agent is offline. Start it on the Mac and try again.");
      const open = (await store.list(C.jobs)).find((j) => j.device_id === dev.id && j.kind === "check_folders" && ["queued", "claimed"].includes(j.status));
      if (open) return { job: { id: open.id, status: open.status }, reused: true };
      const job = await store.insert(C.jobs, { id: newId("job_"), device_id: dev.id, kind: "check_folders", mode: "manual", status: "queued", requested_by: actor, created_at: iso() });
      return { job: { id: job.id, status: job.status } };
    },

    async items(status = "open") {
      const all = (await store.list(C.items)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      let out;
      if (status === "open") out = all.filter((i) => OPEN.includes(i.status));
      else if (status === "all") out = all;
      else if (v.ITEM_STATUSES.includes(status)) out = all.filter((i) => i.status === status);
      else fail(400, "invalid_status", "That isn't a queue.");
      return out.slice(0, 200).map(publicItem);
    },

    async editItem(id, body, actor) {
      const it = await item(id);
      if (!["needs_review", "failed"].includes(it.status)) fail(409, "not_editable", "Only documents waiting for review can be changed.");
      const { value, errors } = v.validateItemEdit(body);
      if (errors.length) fail(400, "invalid_edit", `Check: ${errors.join(", ")}.`);
      const p = await repropose(it, value);
      const cols = columns(p);
      if (value.doc_date !== undefined) cols.date_source = "user";
      if (value.reference !== undefined) cols.reference = value.reference;
      if (value.final_filename) {
        const ext = (/\.[a-z0-9]{1,8}$/i.exec(it.source_name) || [""])[0].toLowerCase();
        cols.final_filename = value.final_filename.toLowerCase().endsWith(ext) ? value.final_filename : `${value.final_filename}${ext}`;
      }
      if ((it.flags || []).includes("duplicate")) cols.flags = [...new Set([...cols.flags, "duplicate"])];
      const next = await store.update(C.items, it.id, { ...cols, status: "needs_review", outcome_code: null, updated_at: iso() }, it.rev);
      await audit({ action: "item_edited", actor, item_id: it.id, stream: it.stream, prior_filename: it.final_filename, final_filename: next.final_filename, destination_key: next.destination_key, outcome: "ok" });
      return publicItem(next);
    },

    /** Approval is explicit and idempotent: the same approval id twice is the same approval. */
    async approve(id, approvalId, confirmLowConfidence, actor) {
      const it = await item(id);
      const decision = v.decideApproval(it, approvalId, { confirmLowConfidence: confirmLowConfidence === true });
      if (decision.action === "replay") return { item: publicItem(it), replay: true };
      if (decision.action === "reject") fail(409, decision.error, {
        approval_id_required: "The approval wasn't recognised. Reload and try again.",
        already_approved: "This document was already approved.",
        not_reviewable: "This document isn't waiting for review.",
        destination_or_filename_missing: "It needs a destination folder and a filename first.",
        unresolved_flags: "Fix the missing client, date or destination before approving.",
        low_confidence_confirmation_required: "Low confidence: tick \"I have checked this\" before approving.",
      }[decision.error]);
      const next = await store.update(C.items, it.id, { status: "approved", approval_id: approvalId, approved_by: actor, approved_at: iso(), outcome_code: null, updated_at: iso() }, it.rev);
      await audit({ action: "approved", actor, item_id: it.id, device_id: it.device_id, stream: it.stream, prior_filename: it.source_name, final_filename: next.final_filename, destination_key: next.destination_key, outcome: "queued_for_move" });
      return { item: publicItem(next) };
    },
    async skip(id, actor) {
      const it = await item(id);
      if (!["needs_review", "failed"].includes(it.status)) fail(409, "not_skippable", "Only documents waiting for review can be skipped.");
      const next = await store.update(C.items, it.id, { status: "skipped", updated_at: iso() }, it.rev);
      await audit({ action: "skipped", actor, item_id: it.id, stream: it.stream, prior_filename: it.source_name, outcome: "skipped" });
      return publicItem(next);
    },
    /** Back to review with a fresh suggestion; it has to be approved again before anything moves. */
    async retry(id, actor) {
      const it = await item(id);
      if (!["needs_review", "failed"].includes(it.status)) fail(409, "not_retryable", "Only documents waiting for review or that failed can be retried.");
      const cols = columns(await repropose(it));
      const next = await store.update(C.items, it.id, { ...cols, status: "needs_review", approval_id: null, approved_by: null, approved_at: null, outcome_code: null, updated_at: iso() }, it.rev);
      await audit({ action: "retry", actor, item_id: it.id, stream: it.stream, prior_filename: it.final_filename, final_filename: next.final_filename, outcome: "needs_review" });
      return publicItem(next);
    },
    async openSource(id, actor) {
      const it = await item(id);
      if (["moved", "synced"].includes(it.status)) fail(409, "already_filed", "It has already been filed.");
      const job = await store.insert(C.jobs, { id: newId("job_"), device_id: it.device_id, kind: "open_source", mode: "manual", item_id: it.id, status: "queued", requested_by: actor, created_at: iso() });
      return { job: { id: job.id, status: job.status } };
    },
    async auditTrail() {
      return (await store.list(C.audit)).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200)
        .map(({ practiceId, rev, ...e }) => e);
    },

    // ---------- the Mac agent ----------
    async pair(body) {
      const code = v.normalisePairingCode(body && body.code);
      if (code.length !== 8) fail(400, "invalid_code", "That isn't a pairing code.");
      const hash = v.hashSecret(code);
      const dev = (await devices()).find((d) => d.status === "pending" && d.pairing_code_hash && v.safeEqualHex(d.pairing_code_hash, hash));
      if (!dev || new Date(dev.pairing_expires_at).getTime() < now()) fail(401, "invalid_or_expired_code", "That code is wrong or has expired. Create a new one.");
      const token = v.generateDeviceToken();
      await store.update(C.devices, dev.id, {
        status: "active", credential_hash: v.hashSecret(token), credential_rotated_at: iso(), pairing_code_hash: null, pairing_expires_at: null,
        name: sanitizeSegment(body.name, 60) || dev.name, agent_version: sanitizeSegment(body.agent_version, 20) || null, last_seen_at: iso(),
      }, dev.rev);
      await audit({ action: "device_paired", actor: dev.paired_by, device_id: dev.id, outcome: "ok" });
      return { device_id: dev.id, token };
    },
    /** The paired agent a credential belongs to, or null. Only the hash is stored. */
    async deviceFor(token) {
      if (!/^xpfd_[A-Za-z0-9_-]{20,}$/.test(String(token || ""))) return null;
      const hash = v.hashSecret(token);
      return (await devices()).find((d) => d.status === "active" && d.credential_hash && v.safeEqualHex(d.credential_hash, hash)) || null;
    },
    async rotate(dev) {
      const token = v.generateDeviceToken();
      await store.update(C.devices, dev.id, { credential_hash: v.hashSecret(token), credential_rotated_at: iso() });
      await audit({ action: "device_credential_rotated", device_id: dev.id, outcome: "ok" });
      return { token };
    },
    /**
     * The instructions for reading one letter with OpenAI, built here from the filing rules, so the agent can only send
     * the letter's text and never its own prompt. Refused unless OpenAI was chosen in Settings.
     */
    async cloudPrompt(dev, stream) {
      if (!STREAMS.includes(stream)) fail(400, "bad_request", "Unknown intake.");
      const cfg = await config();
      if (cfg.settings.classifier !== "openai") fail(403, "cloud_not_chosen", "OpenAI isn't chosen for reading letters. Letters are read on the Mac.");
      const types = cfg.types.filter((t) => t.enabled !== false && (t.allowed_streams || []).includes(stream));
      const aliases = (await matchAliases(cfg, dev.client_folders)).filter((a) => a.enabled !== false);
      const clients = [...(dev.client_folders || []), ...aliases.flatMap((a) => a.aliases || [])].slice(0, 400);
      const system = [
        "You classify a scanned UK accountancy document from its OCR text. Reply with a JSON object only.",
        `Intake stream: ${stream}. Choose type_code only from this list:`,
        ...types.map((t) => `${t.code}: ${t.label}${t.aliases && t.aliases.length ? ` (also: ${t.aliases.join(", ")})` : ""}`),
        stream === "private" ? "" : `Known client names: ${clients.join("; ")}`,
        "Keys: type_code, client_name (addressee or business the letter is about), issue_date, period_start, period_end,",
        "received_date, due_date, payment_date (all YYYY-MM-DD or null), reference (short period or reference text), confidence (0-1).",
        "issue_date is the date the document was issued, not a due or payment date. Use only what the text says.",
      ].filter(Boolean).join("\n");
      return { system, model: cfg.settings.openai_model || null };
    },
    async heartbeat(dev, body) {
      const b = body || {};
      const o = b.ollama || {};
      const patch = {
        last_seen_at: iso(), agent_version: sanitizeSegment(b.agent_version, 20) || null,
        ollama_status: { reachable: o.reachable === true, model: sanitizeSegment(o.model, 80) || null, model_available: o.model_available === true, models: v.cleanList(o.models, 30, 80) },
        roots: v.sanitizeRoots(b.roots),
      };
      if (typeof b.cloud_allowed === "boolean") patch.cloud_allowed = b.cloud_allowed;
      if (Array.isArray(b.client_folders)) patch.client_folders = v.cleanList(b.client_folders, 5000, 100);
      await store.update(C.devices, dev.id, patch);
      const cfg = await config();
      return {
        config: {
          ollama_model: cfg.settings.ollama_model,
          classifier: cfg.settings.classifier,
          types: cfg.types.filter((t) => t.enabled !== false).map((t) => ({ code: t.code, label: t.label, category: t.category, aliases: t.aliases, allowed_streams: t.allowed_streams })),
          client_aliases: (await matchAliases(cfg, patch.client_folders || dev.client_folders)).filter((a) => a.enabled !== false).map((a) => ({ folder_name: a.folder_name, aliases: a.aliases })),
        },
      };
    },
    async poll(dev) {
      await store.update(C.devices, dev.id, { last_seen_at: iso() });
      const jobs = [];
      const mine = (await store.list(C.jobs)).filter((j) => j.device_id === dev.id && j.status === "queued").sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).slice(0, 5);
      for (const j of mine) {
        let claimed;
        try { claimed = await store.update(C.jobs, j.id, { status: "claimed", claimed_at: iso() }, j.rev); } catch { continue; }
        if (j.kind === "open_source") {
          const it = await store.get(C.items, j.item_id);
          if (it && it.device_id === dev.id) jobs.push({ id: claimed.id, kind: j.kind, item: { stream: it.stream, source_name: it.source_name, content_sha256: it.content_sha256 } });
          else await store.update(C.jobs, j.id, { status: "failed", error_code: "item_missing", completed_at: iso() });
        } else jobs.push({ id: claimed.id, kind: j.kind, mode: j.mode });
      }
      // only documents whose approval is recorded are ever handed to the Mac to move
      const moves = (await store.list(C.items)).filter((i) => i.device_id === dev.id && i.status === "approved" && i.approval_id).slice(0, 20)
        .map((i) => ({ id: i.id, approval_id: i.approval_id, stream: i.stream, source_name: i.source_name, content_sha256: i.content_sha256, destination_key: i.destination_key, final_filename: i.final_filename }));
      return { jobs, moves };
    },
    async results(dev, jobId, body) {
      const job = await store.get(C.jobs, String(jobId || ""));
      if (!job || job.device_id !== dev.id || job.status !== "claimed") fail(409, "job_not_claimed", "That job isn't waiting for results.");
      const errorCode = sanitizeSegment(body && body.error_code, 40);
      if (job.kind !== "check_folders" || errorCode) {
        await store.update(C.jobs, job.id, { status: errorCode ? "failed" : "completed", error_code: errorCode || null, completed_at: iso() });
        return { ok: true };
      }
      const reported = (Array.isArray(body && body.items) ? body.items : []).slice(0, MAX_ITEMS).map(sanitizeReportedItem).filter(Boolean);
      const cfg = await config();
      const fresh = await deviceOf(dev.id);
      const clientFolders = (fresh && fresh.client_folders) || [];
      const aliases = await matchAliases(cfg, clientFolders);
      const existing = await store.list(C.items);
      let created = 0;
      for (const r of reported) {
        if (existing.some((i) => i.device_id === dev.id && i.stream === r.stream && i.source_name === r.source_name && i.content_sha256 === r.content_sha256 && OPEN.includes(i.status))) continue;
        const p = proposeFiling({ stream: r.stream, sourceName: r.source_name, scanDate: r.scan_date, extraction: r.extraction }, { ...cfg, aliases, clientFolders });
        if (p.error) continue;
        const cols = columns(p);
        if (existing.some((i) => i.content_sha256 === r.content_sha256 && ["moved", "synced"].includes(i.status))) cols.flags = [...cols.flags, "duplicate"];
        const doc = await store.insert(C.items, { id: newId("fi_"), ...r, ...cols, reference: r.extraction.reference || null, device_id: dev.id, job_id: job.id, status: "needs_review", created_at: iso(), updated_at: iso() });
        existing.push(doc);
        created += 1;
      }
      await store.update(C.jobs, job.id, { status: "completed", found_count: created, completed_at: iso() });
      return { ok: true, created };
    },
    async moveResult(dev, itemId, body) {
      const b = body || {};
      const outcome = MOVE_OUTCOMES.includes(b.outcome) ? b.outcome : null;
      if (!outcome || !v.UUID.test(String(b.approval_id || ""))) fail(400, "invalid_result", "That isn't a move result.");
      const it = await store.get(C.items, String(itemId || ""));
      if (!it || it.device_id !== dev.id || it.approval_id !== b.approval_id) fail(409, "approval_mismatch", "That move wasn't approved.");
      if (it.status !== "approved") return { ok: true, replay: true };
      const moved = outcome === "moved";
      const flags = new Set(it.flags || []);
      if (outcome === "name_conflict") flags.add("name_conflict");
      if (outcome === "destination_missing") flags.add("destination_missing");
      await store.update(C.items, it.id, {
        status: moved ? "moved" : "failed", outcome_code: outcome, moved_at: moved ? iso() : null, flags: [...flags], updated_at: iso(),
        ...(moved ? {} : { approval_id: null, approved_by: null, approved_at: null }),
      }, it.rev);
      await audit({ action: "move", actor: it.approved_by, item_id: it.id, device_id: dev.id, stream: it.stream, prior_filename: it.source_name, final_filename: it.final_filename, destination_key: it.destination_key, outcome });
      return { ok: true };
    },
    /** Sync confirmation is its own step, after the local move. */
    async synced(dev, itemId) {
      const it = await store.get(C.items, String(itemId || ""));
      if (!it || it.device_id !== dev.id || it.status !== "moved") return { ok: false };
      await store.update(C.items, it.id, { status: "synced", sync_confirmed_at: iso() }, it.rev);
      return { ok: true };
    },
  };
}

module.exports = { createFiling, FilingError, sanitizeReportedItem, sanitizeExtraction, COLLECTIONS: C };
