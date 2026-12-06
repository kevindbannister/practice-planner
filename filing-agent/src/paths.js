// Path safety: every source and destination is resolved against a locally
// configured root on every operation. Traversal, symlink escapes and
// unapproved roots are rejected. Folders are never created.
const fs = require('fs');
const path = require('path');

const INTAKE_FOR_STREAM = { client: 'intake_client', practice: 'intake_practice', private: 'intake_private' };
const DEST_FOR_ROOT = { clients: 'dest_clients', practice: 'dest_practice', private: 'dest_private' };
const ROOT_KEYS = [...Object.values(INTAKE_FOR_STREAM), ...Object.values(DEST_FOR_ROOT)];
const STREAM_FOR_DEST = { clients: 'client', practice: 'practice', private: 'private' };

class PathRejected extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function assertSegment(segment) {
  const s = String(segment);
  // eslint-disable-next-line no-control-regex -- deliberately rejecting control characters
  if (!s || s === '.' || s === '..' || s.startsWith('.') || /[/\\\u0000]/.test(s) || s.length > 255) {
    throw new PathRejected('path_rejected');
  }
  return s;
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

async function realRoot(roots, key) {
  if (!ROOT_KEYS.includes(key)) throw new PathRejected('root_not_allowed');
  const configured = roots && roots[key];
  if (!configured || !path.isAbsolute(configured)) throw new PathRejected('root_not_configured');
  let real;
  try {
    real = await fs.promises.realpath(configured);
  } catch {
    throw new PathRejected('root_unreachable');
  }
  const st = await fs.promises.stat(real);
  if (!st.isDirectory()) throw new PathRejected('root_unreachable');
  return real;
}

// Validate a root before saving it to local config.
async function validateRootCandidate(roots, key, candidate) {
  if (!ROOT_KEYS.includes(key)) throw new PathRejected('root_not_allowed');
  if (!path.isAbsolute(candidate)) throw new PathRejected('root_must_be_absolute');
  const real = await fs.promises.realpath(candidate).catch(() => null);
  if (!real) throw new PathRejected('root_unreachable');
  if (!(await fs.promises.stat(real)).isDirectory()) throw new PathRejected('root_not_directory');
  if (real === path.parse(real).root) throw new PathRejected('root_too_broad');
  for (const [otherKey, otherPath] of Object.entries(roots || {})) {
    if (otherKey === key || !otherPath) continue;
    const other = await fs.promises.realpath(otherPath).catch(() => null);
    if (!other) continue;
    const intakeInvolved = key.startsWith('intake_') || otherKey.startsWith('intake_');
    if (intakeInvolved && (isInside(other, real) || isInside(real, other))) throw new PathRejected('roots_overlap');
  }
  return real;
}

// Source: a regular, non-symlink file directly inside the stream's intake root.
async function resolveSource(roots, stream, name) {
  const key = INTAKE_FOR_STREAM[stream];
  if (!key) throw new PathRejected('root_not_allowed');
  const root = await realRoot(roots, key);
  const candidate = path.join(root, assertSegment(name));
  const st = await fs.promises.lstat(candidate).catch(() => null);
  if (!st) throw new PathRejected('source_missing');
  if (st.isSymbolicLink() || !st.isFile()) throw new PathRejected('path_rejected');
  const real = await fs.promises.realpath(candidate);
  if (path.dirname(real) !== root) throw new PathRejected('path_rejected');
  return real;
}

// Destination key "clients/<Client>/<Year>/<Area>" etc. The folder must
// already exist inside the matching destination root; it is never created.
async function resolveDestination(roots, destinationKey, filename, stream) {
  const parts = String(destinationKey || '').split('/');
  const rootName = parts.shift();
  const key = DEST_FOR_ROOT[rootName];
  if (!key) throw new PathRejected('root_not_allowed');
  // Stream binding: an item can only be filed into its own stream's root.
  if (stream && STREAM_FOR_DEST[rootName] !== stream) throw new PathRejected('stream_mismatch');
  if (!parts.length) throw new PathRejected('path_rejected');
  parts.forEach(assertSegment);
  assertSegment(filename);
  const root = await realRoot(roots, key);
  const dir = path.join(root, ...parts);
  const realDir = await fs.promises.realpath(dir).catch(() => null);
  if (!realDir) throw new PathRejected('destination_missing');
  if (!isInside(root, realDir) || realDir === root) throw new PathRejected('path_rejected');
  if (!(await fs.promises.stat(realDir)).isDirectory()) throw new PathRejected('destination_missing');
  return { dir: realDir, file: path.join(realDir, filename) };
}

module.exports = {
  INTAKE_FOR_STREAM, DEST_FOR_ROOT, ROOT_KEYS, PathRejected,
  assertSegment, isInside, realRoot, validateRootCandidate, resolveSource, resolveDestination
};
