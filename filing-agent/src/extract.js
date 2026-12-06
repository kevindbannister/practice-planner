// Local extraction: text layer / local OCR, then local Ollama. Text stays in
// memory on this Mac and is never logged. The one opt-in exception: when OpenAI is
// chosen in Xproflow (and not blocked on this Mac), the text goes to Xproflow's
// server, which reads it with OpenAI and keeps none of it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const MAX_TEXT = 6000;
const DATE_KEYS = ['issue_date', 'period_start', 'period_end', 'received_date', 'due_date', 'payment_date'];

function run(cmd, args, { timeout = 60000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}

async function hasTool(cmd) {
  return (await run('/usr/bin/which', [cmd], { timeout: 5000 })) !== null;
}

// Returns { text, ocr: 'text_layer' | 'ocr' | 'unavailable' }.
async function extractText(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.pdf' && (await hasTool('pdftotext'))) {
    const t = await run('pdftotext', ['-l', '3', '-layout', file, '-']);
    if (t && t.replace(/\s+/g, '').length > 40) return { text: t.slice(0, MAX_TEXT), ocr: 'text_layer' };
  }
  if (!(await hasTool('tesseract'))) return { text: '', ocr: 'unavailable' };
  if (ext !== '.pdf') {
    const t = await run('tesseract', [file, 'stdout', '-l', 'eng']);
    return t ? { text: t.slice(0, MAX_TEXT), ocr: 'ocr' } : { text: '', ocr: 'unavailable' };
  }
  if (!(await hasTool('pdftoppm'))) return { text: '', ocr: 'unavailable' };
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xpf-ocr-'));
  try {
    await run('pdftoppm', ['-r', '200', '-l', '2', '-png', file, path.join(dir, 'p')]);
    let text = '';
    for (const page of (await fs.promises.readdir(dir)).sort()) {
      text += `${(await run('tesseract', [path.join(dir, page), 'stdout', '-l', 'eng'])) || ''}\n`;
      if (text.length > MAX_TEXT) break;
    }
    return { text: text.slice(0, MAX_TEXT), ocr: text.trim() ? 'ocr' : 'unavailable' };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

function assertLocalOllama(host) {
  const u = new URL(host);
  if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname) || u.protocol !== 'http:') {
    throw new Error('ollama_must_be_local');
  }
  return u.origin;
}

async function ollamaStatus(host, model) {
  try {
    const origin = assertLocalOllama(host);
    const res = await fetch(`${origin}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { reachable: false, model, model_available: false, models: [] };
    const body = await res.json();
    const models = (body.models || []).map((m) => m.name).filter(Boolean);
    const available = Boolean(model) && models.some((m) => m === model || m === `${model}:latest`);
    return { reachable: true, model, model_available: available, models };
  } catch {
    return { reachable: false, model, model_available: false, models: [] };
  }
}

function buildPrompt(stream, config) {
  const types = (config.types || []).filter((t) => (t.allowed_streams || []).includes(stream));
  const typeLines = types.map((t) => `${t.code}: ${t.label}${t.aliases && t.aliases.length ? ` (also: ${t.aliases.join(', ')})` : ''}`);
  const clients = [...(config.clientFolders || []), ...(config.client_aliases || []).flatMap((a) => a.aliases || [])].slice(0, 400);
  return [
    'You classify a scanned UK accountancy document. Reply with JSON only.',
    `Intake stream: ${stream}. Choose type_code only from this list:`,
    ...typeLines,
    stream === 'private' ? '' : `Known client names: ${clients.join('; ')}`,
    'Keys: type_code, client_name (addressee or business the letter is about), issue_date, period_start, period_end,',
    'received_date, due_date, payment_date (all YYYY-MM-DD or null), reference (short period or reference text), confidence (0-1).',
    'issue_date is the date the document was issued, not a due or payment date.'
  ].filter(Boolean).join('\n');
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
function normaliseModelOutput(raw, allowedCodes) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const dates = {};
  for (const k of DATE_KEYS) if (typeof o[k] === 'string' && ISO.test(o[k])) dates[k] = o[k];
  const c = Number(o.confidence);
  return {
    typeCode: allowedCodes.includes(o.type_code) ? o.type_code : null,
    clientCandidates: typeof o.client_name === 'string' && o.client_name.trim() ? [o.client_name.trim().slice(0, 100)] : [],
    dates,
    reference: typeof o.reference === 'string' ? o.reference.slice(0, 60) : '',
    confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0.5
  };
}

async function classifyWithOllama(text, stream, config, { host, model }) {
  const origin = assertLocalOllama(host);
  const allowed = (config.types || []).filter((t) => (t.allowed_streams || []).includes(stream)).map((t) => t.code);
  const res = await fetch(`${origin}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify({
      model, stream: false, format: 'json', options: { temperature: 0 },
      messages: [{ role: 'system', content: buildPrompt(stream, config) }, { role: 'user', content: text }]
    })
  });
  if (!res.ok) throw new Error('ollama_failed');
  const body = await res.json();
  return normaliseModelOutput(JSON.parse(body.message && body.message.content), allowed);
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function firstDate(text) {
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const uk = /\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/.exec(text);
  if (uk) return `${uk[3]}-${uk[2].padStart(2, '0')}-${uk[1].padStart(2, '0')}`;
  const long = /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(20\d{2})\b/i.exec(text);
  if (long) return `${long[3]}-${String(MONTHS[long[2].toLowerCase()]).padStart(2, '0')}-${long[1].padStart(2, '0')}`;
  return null;
}

// Fallback when Ollama is unavailable: keyword matching only, always low confidence.
function heuristicClassify(text, stream, config) {
  const lower = text.toLowerCase();
  const types = (config.types || []).filter((t) => (t.allowed_streams || []).includes(stream));
  const type = types.find((t) => [t.label, ...(t.aliases || [])].some((a) => a && lower.includes(a.toLowerCase())));
  const names = [...(config.clientFolders || []), ...(config.client_aliases || []).flatMap((a) => [a.folder_name, ...(a.aliases || [])])];
  const client = names.find((n) => n && n.length > 2 && lower.includes(n.toLowerCase()));
  const date = firstDate(text);
  return { typeCode: type ? type.code : null, clientCandidates: client ? [client] : [], dates: date ? { issue_date: date } : {}, reference: '', confidence: 0.4 };
}

// cloud: optional async (text) => { result, model } that reads the text with OpenAI through Xproflow.
async function extractMetadata(file, stream, config, ollama, cloud) {
  const { text, ocr } = await extractText(file);
  if (!text.trim()) return { typeCode: null, clientCandidates: [], dates: {}, reference: '', confidence: 0, engine: 'none', ocr };
  return { ...(await classifyText(text, stream, config, ollama, cloud)), ocr };
}

async function classifyText(text, stream, config, ollama, cloud) {
  const allowed = (config.types || []).filter((t) => (t.allowed_streams || []).includes(stream)).map((t) => t.code);
  if (cloud) {
    try {
      const { result, model } = await cloud(text);
      return { ...normaliseModelOutput(result, allowed), engine: `openai:${model || ''}`.slice(0, 40) };
    } catch {
      // fall back to Ollama on this Mac, then the keyword match
    }
  }
  if (ollama && ollama.model) {
    try {
      return { ...(await classifyWithOllama(text, stream, config, ollama)), engine: `ollama:${ollama.model}`.slice(0, 40) };
    } catch {
      // fall through to the local heuristic; never to a cloud model unless one was chosen
    }
  }
  return { ...heuristicClassify(text, stream, config), engine: 'heuristic' };
}

module.exports = { extractText, assertLocalOllama, ollamaStatus, buildPrompt, normaliseModelOutput, heuristicClassify, firstDate, extractMetadata, classifyText };
