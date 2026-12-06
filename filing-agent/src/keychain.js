// Device credential storage. macOS: login Keychain via /usr/bin/security,
// with the secret passed on stdin (never in argv). Other platforms are only
// allowed with XPF_AGENT_DEV_FILE_STORE=1 for development and tests.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { configDir } = require('./config');

const SERVICE = 'Xproflow Filing Agent';
const devFile = () => path.join(configDir(), 'credential.dev');
const useDevStore = () => process.platform !== 'darwin' && process.env.XPF_AGENT_DEV_FILE_STORE === '1';
const SAFE = /^[A-Za-z0-9_-]+$/;

function assertSupported() {
  if (process.platform !== 'darwin' && !useDevStore()) throw new Error('keychain_unavailable');
}

function securityInteractive(command) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/security', ['-i'], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('keychain_write_failed'))));
    child.stdin.end(`${command}\n`);
  });
}

async function setToken(account, token) {
  assertSupported();
  if (!SAFE.test(account) || !SAFE.test(token)) throw new Error('invalid_credential_format');
  if (useDevStore()) {
    fs.mkdirSync(configDir(), { recursive: true, mode: 0o700 });
    fs.writeFileSync(devFile(), JSON.stringify({ account, token }), { mode: 0o600 });
    return;
  }
  await securityInteractive(`add-generic-password -U -s "${SERVICE}" -a "${account}" -w "${token}"`);
}

function getToken(account) {
  assertSupported();
  if (useDevStore()) {
    try {
      const d = JSON.parse(fs.readFileSync(devFile(), 'utf8'));
      return Promise.resolve(d.account === account ? d.token : null);
    } catch {
      return Promise.resolve(null);
    }
  }
  return new Promise((resolve) => {
    execFile('/usr/bin/security', ['find-generic-password', '-s', SERVICE, '-a', account, '-w'], (err, stdout) =>
      resolve(err ? null : String(stdout).trim() || null));
  });
}

function deleteToken(account) {
  if (useDevStore()) {
    fs.rmSync(devFile(), { force: true });
    return Promise.resolve();
  }
  if (process.platform !== 'darwin') return Promise.resolve();
  return new Promise((resolve) => execFile('/usr/bin/security', ['delete-generic-password', '-s', SERVICE, '-a', account], () => resolve()));
}

module.exports = { SERVICE, setToken, getToken, deleteToken };
