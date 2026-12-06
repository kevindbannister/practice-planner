// Manual intake check: list stable candidate files in each intake root.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { INTAKE_FOR_STREAM, realRoot } = require('./paths');

const EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.tif', '.tiff', '.heic']);
const PARTIAL = /(\.(download|crdownload|part|partial|tmp)$)|(^~\$)/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex')));
  });
}

function isCandidateName(name) {
  return !name.startsWith('.') && !PARTIAL.test(name) && EXTENSIONS.has(path.extname(name).toLowerCase());
}

async function listCandidates(root) {
  const entries = await fs.promises.readdir(root, { withFileTypes: true });
  const out = [];
  for (const e of entries) {
    if (!e.isFile() || !isCandidateName(e.name)) continue; // symlinks and folders are skipped
    const st = await fs.promises.lstat(path.join(root, e.name));
    if (st.isFile()) out.push({ name: e.name, size: st.size, mtimeMs: st.mtimeMs });
  }
  return out;
}

// A file is stable when size and mtime are unchanged across the wait and it
// was last modified at least `minAgeMs` ago (scanner/sync has finished).
async function stableCandidates(root, { stableMs = 5000, minAgeMs = 10000, now = Date.now } = {}) {
  const first = await listCandidates(root);
  if (!first.length) return [];
  await sleep(stableMs);
  const second = new Map((await listCandidates(root)).map((f) => [f.name, f]));
  return first.filter((f) => {
    const s = second.get(f.name);
    return s && s.size === f.size && s.mtimeMs === f.mtimeMs && s.size > 0 && now() - s.mtimeMs >= Math.max(minAgeMs, stableMs);
  });
}

async function scanIntakes(roots, opts = {}) {
  const results = [];
  const skipped = [];
  for (const [stream, key] of Object.entries(INTAKE_FOR_STREAM)) {
    let root;
    try {
      root = await realRoot(roots, key);
    } catch (e) {
      skipped.push({ stream, code: e.code || 'root_unreachable' });
      continue;
    }
    for (const f of await stableCandidates(root, opts)) {
      const file = path.join(root, f.name);
      results.push({ stream, name: f.name, file, size: f.size, scanDate: new Date(f.mtimeMs).toLocaleDateString('en-CA') });
    }
  }
  return { results, skipped };
}

async function listClientFolders(roots) {
  try {
    const root = await realRoot(roots, 'dest_clients');
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort().slice(0, 5000);
  } catch {
    return null;
  }
}

module.exports = { sha256File, isCandidateName, listCandidates, stableCandidates, scanIntakes, listClientFolders };
