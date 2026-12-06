// Pure filing rules for Document Filing: date selection, stream-bound routing, destination keys and
// date-first filenames. No I/O and no document contents.

const STREAMS = ['client', 'practice', 'private'];
const DATE_RULES = ['issue_date', 'period', 'period_end', 'received_date', 'due_date', 'payment_date'];
const TEMPLATE_TOKENS = ['date', 'party', 'type', 'ref'];
const DEFAULT_TEMPLATE = '{date} - {party} - {type} - {ref}';
const FALLBACK_TYPE = { client: 'client_business_record', practice: 'practice_correspondence', private: 'private_personal_record' };
const ROOT_FOR_STREAM = { client: 'clients', practice: 'practice', private: 'private' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// Strip characters that are unsafe in macOS/OneDrive/Drive names and collapse whitespace.
function sanitizeSegment(value, max = 80) {
  return String(value || '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- deliberately rejecting control characters
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|#%]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, max)
    .trim();
}

function sanitizeExtension(ext) {
  const clean = String(ext || '').toLowerCase().replace(/^\./, '').replace(/[^a-z0-9]/g, '').slice(0, 8);
  return clean ? `.${clean}` : '';
}

function extensionOf(name) {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''));
  return m ? `.${m[1].toLowerCase()}` : '';
}

function validateTemplate(template) {
  const t = String(template || '');
  if (!t.trim()) return { ok: false, error: 'template_empty' };
  if (t.length > 120) return { ok: false, error: 'template_too_long' };
  if (/[\\/:*?"<>|]/.test(t.replace(/\{[a-z]+\}/g, ''))) return { ok: false, error: 'template_invalid_characters' };
  const tokens = [...t.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]);
  const unknown = tokens.filter((x) => !TEMPLATE_TOKENS.includes(x));
  if (unknown.length) return { ok: false, error: 'template_unknown_token', tokens: unknown };
  if (!t.startsWith('{date}')) return { ok: false, error: 'template_must_start_with_date' };
  return { ok: true };
}

// Choose the filing date for a type's rule. Returns { date, dateEnd, source, flags }.
function chooseDate(rule, dates = {}, scanDate) {
  const flags = [];
  const pick = (key) => (isIsoDate(dates[key]) ? dates[key] : null);
  let date = null;
  let dateEnd = null;
  let source = rule;
  if (rule === 'period') {
    const start = pick('period_start');
    const end = pick('period_end');
    if (start && end && start <= end) {
      date = start;
      dateEnd = end;
    } else if (end) {
      date = end;
      source = 'period_end';
    }
  } else if (DATE_RULES.includes(rule)) {
    date = pick(rule);
  }
  // Fall back to the document's issue date only for period-style rules; never
  // silently swap an issue-date rule for a due/payment date.
  if (!date && (rule === 'period' || rule === 'period_end') && pick('issue_date')) {
    date = pick('issue_date');
    source = 'issue_date';
  }
  if (!date && isIsoDate(scanDate)) {
    date = scanDate;
    source = 'scan_date';
    flags.push('scan_date_used');
  }
  if (!date) {
    flags.push('missing_date');
    source = 'none';
  }
  return { date, dateEnd, source, flags };
}

// Stream is authoritative: the type must allow the intake stream, otherwise
// the stream's general type is used and the item is flagged.
function resolveType(stream, typeCode, types) {
  const enabled = (types || []).filter((t) => t.enabled !== false);
  const wanted = enabled.find((t) => t.code === typeCode);
  if (wanted && (wanted.allowed_streams || []).includes(stream)) return { type: wanted, flags: [] };
  const fallback = enabled.find((t) => t.code === FALLBACK_TYPE[stream] && (t.allowed_streams || []).includes(stream))
    || enabled.find((t) => (t.allowed_streams || []).includes(stream));
  const flags = typeCode ? ['type_not_allowed_for_stream'] : ['type_unknown'];
  return { type: fallback || null, flags: fallback ? flags : [...flags, 'no_type_for_stream'] };
}

function yearOf(date, dateEnd) {
  const d = dateEnd || date;
  return isIsoDate(d) ? d.slice(0, 4) : null;
}

// Opaque destination key resolved by the agent against its local roots.
// client:   clients/<Client folder>/<Year>/<Area>
// practice: practice/<Area>/<Year>
// private:  private/<Area>/<Year>
function destinationFor({ stream, clientFolder, area, year }) {
  const root = ROOT_FOR_STREAM[stream];
  const a = sanitizeSegment(area, 60);
  if (!root || !a || !year) return null;
  if (stream === 'client') {
    const c = sanitizeSegment(clientFolder, 100);
    if (!c) return null;
    return { key: [root, c, year, a].join('/'), root, segments: [c, year, a] };
  }
  return { key: [root, a, year].join('/'), root, segments: [a, year] };
}

function buildFilename({ template, date, dateEnd, party, typeLabel, reference, extension }) {
  const tpl = validateTemplate(template).ok ? template : DEFAULT_TEMPLATE;
  const dateText = date ? (dateEnd && dateEnd !== date ? `${date} to ${dateEnd}` : date) : 'Undated';
  const values = {
    date: dateText,
    party: sanitizeSegment(party, 80),
    type: sanitizeSegment(typeLabel, 80),
    ref: sanitizeSegment(reference, 60)
  };
  const parts = tpl.split(' - ').map((part) => part.replace(/\{([a-z]+)\}/g, (_, k) => values[k] || '').trim());
  const base = sanitizeSegment(parts.filter(Boolean).join(' - '), 180);
  return `${base}${sanitizeExtension(extension)}`;
}

function partyFor(stream, clientFolder, settings = {}) {
  if (stream === 'client') return clientFolder || '';
  if (stream === 'practice') return settings.practice_label || 'Practice';
  return settings.private_label || 'Personal';
}

// Match an extracted client name/addressee against local client folder names and aliases.
function matchClient(candidates, clientFolders = [], aliases = []) {
  const norm = (s) => String(s || '').toLowerCase().replace(/\b(ltd|limited|llp|plc|the)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const names = (candidates || []).map(norm).filter(Boolean);
  if (!names.length) return null;
  for (const folder of clientFolders) {
    if (names.includes(norm(folder))) return { folder, via: 'folder' };
  }
  for (const a of aliases) {
    if (a.enabled === false) continue;
    if ((a.aliases || []).some((x) => names.includes(norm(x))) || names.includes(norm(a.folder_name))) {
      return { folder: a.folder_name, via: 'alias' };
    }
  }
  return null;
}

/**
 * Turn agent extraction metadata into a reviewable proposal.
 * input: { stream, sourceName, scanDate, extraction: { typeCode, clientCandidates, dates, reference, confidence } }
 */
function proposeFiling(input, config) {
  const { stream, sourceName, scanDate } = input;
  const ex = input.extraction || {};
  const settings = config.settings || {};
  const flags = [];
  if (!STREAMS.includes(stream)) return { error: 'invalid_stream' };

  const { type, flags: typeFlags } = resolveType(stream, ex.typeCode, config.types);
  flags.push(...typeFlags);

  let clientFolder = null;
  let linkedClient = null;
  const match = matchClient(ex.clientCandidates, config.clientFolders, config.aliases);
  if (stream === 'client') {
    clientFolder = match ? match.folder : null;
    if (!clientFolder) flags.push('client_not_matched');
    else if (config.clientFolders && config.clientFolders.length && !config.clientFolders.includes(clientFolder)) {
      flags.push('destination_missing');
    }
  } else if (stream === 'practice' && match) {
    linkedClient = match.folder; // metadata only; practice stays practice
  }

  const rule = type ? type.date_rule : 'issue_date';
  const chosen = chooseDate(rule, ex.dates, scanDate);
  flags.push(...chosen.flags);

  const year = yearOf(chosen.date, chosen.dateEnd);
  const destination = type ? destinationFor({ stream, clientFolder, area: type.destination_area, year }) : null;
  if (!destination) flags.push('destination_incomplete');

  const filename = buildFilename({
    template: (type && type.filename_template) || DEFAULT_TEMPLATE,
    date: chosen.date,
    dateEnd: chosen.dateEnd,
    party: partyFor(stream, clientFolder, settings),
    typeLabel: type ? type.label : 'Document',
    reference: ex.reference,
    extension: extensionOf(sourceName)
  });

  let confidence = Number(ex.confidence);
  if (!Number.isFinite(confidence)) confidence = 0;
  confidence = Math.max(0, Math.min(1, confidence));
  const penalties = ['type_unknown', 'type_not_allowed_for_stream', 'client_not_matched', 'scan_date_used', 'missing_date'];
  for (const f of flags) if (penalties.includes(f)) confidence = Math.min(confidence, 0.5);
  const threshold = Number.isFinite(Number(settings.low_confidence_threshold)) ? Number(settings.low_confidence_threshold) : 0.75;
  if (confidence < threshold) flags.push('low_confidence');

  return {
    stream,
    documentTypeCode: type ? type.code : null,
    clientFolder,
    linkedClient,
    date: chosen.date,
    dateEnd: chosen.dateEnd,
    dateSource: chosen.source,
    year,
    destinationKey: destination ? destination.key : null,
    destinationArea: type ? type.destination_area : null,
    proposedFilename: filename,
    confidence,
    flags: [...new Set(flags)]
  };
}

module.exports = {
  STREAMS,
  DATE_RULES,
  TEMPLATE_TOKENS,
  DEFAULT_TEMPLATE,
  FALLBACK_TYPE,
  isIsoDate,
  sanitizeSegment,
  extensionOf,
  validateTemplate,
  chooseDate,
  resolveType,
  destinationFor,
  buildFilename,
  matchClient,
  proposeFiling
};
