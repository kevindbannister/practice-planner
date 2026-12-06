// Polling loop: heartbeat, run manual check jobs, perform approved moves.
// Logs contain counts and status codes only: no file contents, OCR text,
// tokens or file paths.
const { execFile } = require('child_process');
const { ROOT_KEYS, realRoot, resolveSource } = require('./paths');
const { scanIntakes, listClientFolders, sha256File } = require('./scan');
const { extractMetadata, ollamaStatus } = require('./extract');
const { moveApproved } = require('./mover');

const VERSION = require('../package.json').version;
const ROOT_LABELS = {
  intake_client: 'Client intake', intake_practice: 'Practice intake', intake_private: 'Private intake',
  dest_clients: 'Clients destination', dest_practice: 'Practice destination', dest_private: 'Private destination (Google Drive)'
};

const log = (msg, fields) => console.log(`[xpf-agent] ${msg}`, fields ? JSON.stringify(fields) : '');

async function rootStatus(roots) {
  const out = [];
  for (const key of ROOT_KEYS) {
    let reachable = false;
    if (roots[key]) reachable = await realRoot(roots, key).then(() => true, () => false);
    out.push({ key, label: ROOT_LABELS[key], configured: Boolean(roots[key]), reachable });
  }
  return out;
}

async function heartbeat(ctx) {
  const { cfg, call } = ctx;
  const model = cfg.ollama.model || (ctx.remote && ctx.remote.ollama_model) || null;
  ctx.clientFolders = (await listClientFolders(cfg.roots)) || [];
  const body = {
    agent_version: VERSION,
    ollama: await ollamaStatus(cfg.ollama.host, model),
    roots: await rootStatus(cfg.roots),
    client_folders: ctx.clientFolders,
    cloud_allowed: cfg.cloudClassifier !== 'block'
  };
  const res = await call('/api/docfiling/agent/heartbeat', body);
  ctx.remote = res.config || {};
  ctx.ollamaModel = cfg.ollama.model || ctx.remote.ollama_model || null;
  return body;
}

// OpenAI only when it is chosen in Xproflow and this Mac hasn't blocked it.
const useOpenAI = (ctx) => Boolean(ctx.remote && ctx.remote.classifier === 'openai' && ctx.cfg.cloudClassifier !== 'block');

async function runCheck(ctx, job) {
  const { cfg, call } = ctx;
  const { results, skipped } = await scanIntakes(cfg.roots, { stableMs: cfg.stableSeconds * 1000 });
  const config = { types: ctx.remote.types || [], client_aliases: ctx.remote.client_aliases || [], clientFolders: ctx.clientFolders || [] };
  const useCloud = useOpenAI(ctx);
  const items = [];
  for (const r of results) {
    const cloud = useCloud ? (text) => call('/api/docfiling/agent/classify', { stream: r.stream, text }) : null;
    const extraction = await extractMetadata(r.file, r.stream, config, { host: cfg.ollama.host, model: ctx.ollamaModel }, cloud);
    items.push({ stream: r.stream, source_name: r.name, size: r.size, scan_date: r.scanDate, sha256: await sha256File(r.file), extraction });
  }
  const res = await call('/api/docfiling/agent/results', { job_id: job.id, items });
  log('check complete', { found: items.length, reader: useCloud ? 'openai' : 'local', created: res.created, skipped_roots: skipped.map((s) => `${s.stream}:${s.code}`) });
}

async function runOpenSource(ctx, job) {
  let errorCode = null;
  try {
    const file = await resolveSource(ctx.cfg.roots, job.item.stream, job.item.source_name);
    if ((await sha256File(file)) !== job.item.content_sha256) errorCode = 'source_changed';
    else if (process.platform === 'darwin') execFile('/usr/bin/open', [file]);
    else errorCode = 'open_unsupported';
  } catch (e) {
    errorCode = e.code || 'open_failed';
  }
  await ctx.call('/api/docfiling/agent/results', { job_id: job.id, ...(errorCode ? { error_code: errorCode } : {}) });
}

async function runMoves(ctx, moves) {
  for (const move of moves) {
    const outcome = await moveApproved(ctx.cfg.roots, move);
    await ctx.call('/api/docfiling/agent/move-result', { item_id: move.id, approval_id: move.approval_id, outcome });
    log('move', { outcome });
  }
}

async function tick(ctx) {
  if (!ctx.lastHeartbeat || Date.now() - ctx.lastHeartbeat > 60000) {
    await heartbeat(ctx);
    ctx.lastHeartbeat = Date.now();
  }
  const { jobs, moves } = await ctx.call('/api/docfiling/agent/poll', {});
  for (const job of jobs || []) {
    try {
      if (job.kind === 'check_folders') await runCheck(ctx, job);
      else if (job.kind === 'open_source') await runOpenSource(ctx, job);
    } catch (e) {
      log('job failed', { kind: job.kind, code: e.code || 'job_failed' });
      await ctx.call('/api/docfiling/agent/results', { job_id: job.id, error_code: 'agent_error' }).catch(() => {});
    }
  }
  if (moves && moves.length) await runMoves(ctx, moves);
}

module.exports = { VERSION, ROOT_LABELS, rootStatus, heartbeat, runCheck, runMoves, tick, useOpenAI };
