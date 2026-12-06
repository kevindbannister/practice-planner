#!/usr/bin/env node
// Xproflow Document Filing: the local Mac agent's command line.
const path = require('path');
const config = require('../src/config');
const keychain = require('../src/keychain');
const { createApi, ApiError } = require('../src/api');
const { ROOT_KEYS, validateRootCandidate } = require('../src/paths');
const { VERSION, rootStatus, tick, heartbeat } = require('../src/agent');
const { ollamaStatus } = require('../src/extract');

const [cmd, ...args] = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const out = (s) => process.stdout.write(`${s}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function context() {
  const cfg = config.load();
  if (!cfg.server || !cfg.deviceId) throw new Error('not_paired: run "xpf-filing-agent pair --server <url> --code <code>"');
  const token = await keychain.getToken(cfg.deviceId);
  if (!token) throw new Error('credential_missing: pair this Mac again');
  return { cfg, call: createApi(cfg.server, token) };
}

const commands = {
  async pair() {
    const server = config.validateServer(flag('server') || '');
    const code = flag('code');
    if (!code) throw new Error('usage: pair --server https://<your Xproflow address> --code ABCD-EFGH [--name "Office Mac"]');
    const res = await createApi(server)('/api/docfiling/agent/pair', { code, name: flag('name') || 'Mac filing agent', agent_version: VERSION });
    const cfg = config.load();
    if (cfg.deviceId) await keychain.deleteToken(cfg.deviceId);
    await keychain.setToken(res.device_id, res.token);
    config.save({ ...cfg, server, deviceId: res.device_id });
    out('Paired. Credential stored in the Keychain.');
  },
  async rotate() {
    const ctx = await context();
    const res = await ctx.call('/api/docfiling/agent/rotate', {});
    await keychain.setToken(ctx.cfg.deviceId, res.token);
    out('Device credential rotated.');
  },
  async unpair() {
    const cfg = config.load();
    if (cfg.deviceId) await keychain.deleteToken(cfg.deviceId);
    config.save({ ...cfg, deviceId: null });
    out('Local credential removed. Revoke the agent in Xproflow (Files > Scan filing > Agent & settings) as well.');
  },
  async roots() {
    const [action, key, dir] = args;
    const cfg = config.load();
    if (action === 'set') {
      if (!ROOT_KEYS.includes(key) || !dir) throw new Error(`usage: roots set <${ROOT_KEYS.join('|')}> <absolute folder>`);
      cfg.roots[key] = await validateRootCandidate(cfg.roots, key, path.resolve(dir));
      config.save(cfg);
      out(`${key} set.`);
    } else if (action === 'clear') {
      delete cfg.roots[key];
      config.save(cfg);
      out(`${key} cleared.`);
    } else {
      for (const r of await rootStatus(cfg.roots)) out(`${r.key.padEnd(16)} ${r.configured ? (r.reachable ? 'ok         ' : 'unreachable') : 'not set    '} ${cfg.roots[r.key] || ''}`);
    }
  },
  async model() {
    const cfg = config.load();
    if (args[0] === 'set' && args[1]) cfg.ollama.model = args[1];
    else if (args[0] === 'clear') cfg.ollama.model = null;
    config.save(cfg);
    const s = await ollamaStatus(cfg.ollama.host, cfg.ollama.model);
    out(`Ollama ${s.reachable ? 'reachable' : 'not reachable'} at ${cfg.ollama.host}; model ${cfg.ollama.model || '(use Xproflow setting)'} ${s.model_available ? 'available' : 'not available'}`);
  },
  async cloud() {
    const cfg = config.load();
    if (args[0] === 'allow' || args[0] === 'block') cfg.cloudClassifier = args[0];
    config.save(cfg);
    out(cfg.cloudClassifier === 'block'
      ? 'OpenAI blocked on this Mac: letters are read here (Ollama, then keywords) whatever Xproflow chooses.'
      : 'OpenAI allowed: if Xproflow chooses OpenAI, each letter\'s text goes to Xproflow\'s server to be read by OpenAI.');
  },
  async status() {
    const cfg = config.load();
    out(`Agent ${VERSION}; server ${cfg.server || 'not set'}; paired ${cfg.deviceId ? 'yes' : 'no'}; config ${config.configFile()}`);
    await commands.roots.call(null);
    if (cfg.deviceId) {
      const ctx = await context();
      await heartbeat(ctx);
      out('Heartbeat sent.');
    }
  },
  async once() {
    await tick(await context());
  },
  async run() {
    const ctx = await context();
    out(`Polling every ${ctx.cfg.pollSeconds}s. Ctrl+C to stop.`);
    for (;;) {
      try {
        await tick(ctx);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) throw new Error('device_revoked_or_invalid: pair again');
        console.error('[xpf-agent] poll failed', e.code || e.message);
      }
      await sleep(ctx.cfg.pollSeconds * 1000);
    }
  }
};

(commands[cmd] || (async () => out('Commands: pair, roots [list|set|clear], model [set|clear], cloud [allow|block], status, once, run, rotate, unpair')))()
  .catch((e) => {
    console.error(`[xpf-agent] ${e.message}`);
    process.exit(1);
  });
