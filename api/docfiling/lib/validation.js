// Secrets, pairing codes and input validation for document filing.
const crypto = require('crypto');
const { STREAMS, DATE_RULES, validateTemplate, sanitizeSegment, isIsoDate } = require('./naming');

const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIRING_TTL_MS = 10 * 60 * 1000;
const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const ROOT_KEYS = ['intake_client', 'intake_practice', 'intake_private', 'dest_clients', 'dest_practice', 'dest_private'];
const ITEM_STATUSES = ['needs_review', 'approved', 'moved', 'synced', 'skipped', 'failed'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const hashSecret = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function generatePairingCode() {
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (const b of bytes) code += PAIRING_ALPHABET[b % PAIRING_ALPHABET.length];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

const normalisePairingCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const generateDeviceToken = () => `xpfd_${crypto.randomBytes(32).toString('base64url')}`;

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

const isOnline = (device, now = Date.now()) =>
  Boolean(device && device.status === 'active' && device.last_seen_at && now - new Date(device.last_seen_at).getTime() < ONLINE_WINDOW_MS);

const cleanList = (list, max = 20, len = 80) =>
  [...new Set((Array.isArray(list) ? list : []).map((x) => sanitizeSegment(x, len)).filter(Boolean))].slice(0, max);

function validateTypeInput(body, { partial = false } = {}) {
  const out = {};
  const errors = [];
  const has = (k) => Object.prototype.hasOwnProperty.call(body || {}, k);
  if (!partial || has('code')) {
    const code = String(body.code || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{1,47}$/.test(code)) errors.push('code');
    else out.code = code;
  }
  if (!partial || has('label')) {
    const label = sanitizeSegment(body.label, 80);
    if (!label) errors.push('label');
    else out.label = label;
  }
  if (!partial || has('category')) out.category = sanitizeSegment(body.category, 60) || 'General';
  if (!partial || has('allowed_streams')) {
    const streams = (Array.isArray(body.allowed_streams) ? body.allowed_streams : []).filter((s) => STREAMS.includes(s));
    if (!streams.length) errors.push('allowed_streams');
    else out.allowed_streams = [...new Set(streams)];
  }
  if (!partial || has('date_rule')) {
    if (!DATE_RULES.includes(body.date_rule)) errors.push('date_rule');
    else out.date_rule = body.date_rule;
  }
  if (!partial || has('filename_template')) {
    if (!validateTemplate(body.filename_template).ok) errors.push('filename_template');
    else out.filename_template = String(body.filename_template).trim();
  }
  if (!partial || has('destination_area')) {
    const area = sanitizeSegment(body.destination_area, 60);
    if (!area) errors.push('destination_area');
    else out.destination_area = area;
  }
  if (!partial || has('aliases')) out.aliases = cleanList(body.aliases);
  if (has('enabled')) out.enabled = body.enabled !== false;
  return { value: out, errors };
}

function validateAliasInput(body) {
  const errors = [];
  const folder = sanitizeSegment(body && body.folder_name, 100);
  if (!folder) errors.push('folder_name');
  const aliases = cleanList(body && body.aliases, 30, 100);
  return { value: { folder_name: folder, aliases, enabled: !(body && body.enabled === false) }, errors };
}

// What reads the letters' text: Ollama on the Mac (text stays there), or OpenAI through Xproflow's server, chosen in Settings.
const CLASSIFIERS = ['ollama', 'openai'];

function validateSettingsInput(body) {
  const errors = [];
  const out = {};
  const t = Number(body && body.low_confidence_threshold);
  if (body && body.low_confidence_threshold !== undefined) {
    if (!Number.isFinite(t) || t < 0.3 || t > 0.99) errors.push('low_confidence_threshold');
    else out.low_confidence_threshold = Math.round(t * 100) / 100;
  }
  if (body && body.practice_label !== undefined) out.practice_label = sanitizeSegment(body.practice_label, 40) || 'Practice';
  if (body && body.private_label !== undefined) out.private_label = sanitizeSegment(body.private_label, 40) || 'Personal';
  if (body && body.ollama_model !== undefined) {
    const m = String(body.ollama_model || '').trim();
    if (m && !/^[A-Za-z0-9._:/-]{1,80}$/.test(m)) errors.push('ollama_model');
    else out.ollama_model = m || null;
  }
  if (body && body.classifier !== undefined) {
    if (!CLASSIFIERS.includes(body.classifier)) errors.push('classifier');
    else out.classifier = body.classifier;
  }
  if (body && body.openai_model !== undefined) {
    const m = String(body.openai_model || '').trim();
    if (m && !/^[A-Za-z0-9._:-]{1,80}$/.test(m)) errors.push('openai_model');
    else out.openai_model = m || null;
  }
  return { value: out, errors };
}

// Reviewer edits to an item; only metadata fields, never contents.
function validateItemEdit(body) {
  const errors = [];
  const out = {};
  const b = body || {};
  if (b.document_type_code !== undefined) {
    if (!/^[a-z][a-z0-9_]{1,47}$/.test(String(b.document_type_code))) errors.push('document_type_code');
    else out.document_type_code = b.document_type_code;
  }
  if (b.client_folder !== undefined) out.client_folder = sanitizeSegment(b.client_folder, 100) || null;
  for (const k of ['doc_date', 'doc_date_end']) {
    if (b[k] !== undefined) {
      if (b[k] === null || b[k] === '') out[k] = null;
      else if (!isIsoDate(b[k])) errors.push(k);
      else out[k] = b[k];
    }
  }
  if (out.doc_date && out.doc_date_end && out.doc_date_end < out.doc_date) errors.push('doc_date_end');
  if (b.reference !== undefined) out.reference = sanitizeSegment(b.reference, 60);
  if (b.final_filename !== undefined) {
    const name = sanitizeSegment(b.final_filename, 200);
    if (b.final_filename && !/^\d{4}-\d{2}-\d{2}/.test(name)) errors.push('final_filename');
    else out.final_filename = name || null;
  }
  return { value: out, errors };
}

/**
 * Idempotent approval decision. Returns { action: 'approve' | 'replay' | 'reject', error? }.
 */
function decideApproval(item, approvalId, { confirmLowConfidence = false } = {}) {
  if (!UUID.test(String(approvalId || ''))) return { action: 'reject', error: 'approval_id_required' };
  if (item.approval_id) {
    return item.approval_id === approvalId ? { action: 'replay' } : { action: 'reject', error: 'already_approved' };
  }
  if (item.status !== 'needs_review' && item.status !== 'failed') return { action: 'reject', error: 'not_reviewable' };
  if (!item.destination_key || !item.final_filename) return { action: 'reject', error: 'destination_or_filename_missing' };
  const flags = item.flags || [];
  if (flags.includes('missing_date') || flags.includes('destination_incomplete') || flags.includes('client_not_matched')) {
    return { action: 'reject', error: 'unresolved_flags' };
  }
  if (flags.includes('low_confidence') && !confirmLowConfidence) return { action: 'reject', error: 'low_confidence_confirmation_required' };
  return { action: 'approve' };
}

// Agent-reported root status: keys and labels only. Paths are never accepted.
function sanitizeRoots(roots) {
  return (Array.isArray(roots) ? roots : [])
    .filter((r) => r && ROOT_KEYS.includes(r.key))
    .map((r) => ({ key: r.key, label: sanitizeSegment(r.label, 60) || r.key, configured: r.configured === true, reachable: r.reachable === true }));
}

module.exports = {
  CLASSIFIERS,
  PAIRING_TTL_MS,
  ROOT_KEYS,
  ITEM_STATUSES,
  UUID,
  hashSecret,
  generatePairingCode,
  normalisePairingCode,
  generateDeviceToken,
  safeEqualHex,
  isOnline,
  cleanList,
  validateTypeInput,
  validateAliasInput,
  validateSettingsInput,
  validateItemEdit,
  decideApproval,
  sanitizeRoots
};
