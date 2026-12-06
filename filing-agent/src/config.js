// Local agent configuration. Absolute paths live only in this file on the Mac.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_DIR = process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Xproflow Filing Agent')
  : path.join(os.homedir(), '.config', 'xproflow-filing-agent');

const configDir = () => process.env.XPF_AGENT_CONFIG_DIR || DEFAULT_DIR;
const configFile = () => path.join(configDir(), 'config.json');

const DEFAULTS = {
  server: null,
  deviceId: null,
  roots: {},
  ollama: { host: 'http://127.0.0.1:11434', model: null },
  pollSeconds: 15,
  stableSeconds: 5,
  // 'block' stops this Mac sending letters' text to OpenAI even if Xproflow chooses it
  cloudClassifier: 'allow'
};

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    return { ...DEFAULTS, ...raw, ollama: { ...DEFAULTS.ollama, ...(raw.ollama || {}) }, roots: { ...(raw.roots || {}) } };
  } catch {
    return { ...DEFAULTS, ollama: { ...DEFAULTS.ollama }, roots: {} };
  }
}

function save(cfg) {
  fs.mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  const tmp = `${configFile()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, configFile());
}

// The Xproflow server must be HTTPS (plain HTTP only for localhost development).
function validateServer(url) {
  const u = new URL(url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('server_must_use_https');
  return u.origin;
}

module.exports = { configDir, configFile, load, save, validateServer };
