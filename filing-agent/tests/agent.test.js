const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const paths = require('../src/paths');
const { moveApproved } = require('../src/mover');
const { stableCandidates, isCandidateName } = require('../src/scan');
const ex = require('../src/extract');
const { validateServer } = require('../src/config');

function sandbox() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xpf-agent-')));
  const roots = {};
  for (const k of paths.ROOT_KEYS) {
    roots[k] = path.join(base, k);
    fs.mkdirSync(roots[k]);
  }
  fs.mkdirSync(path.join(roots.dest_clients, 'Acme Ltd', '2026', 'VAT'), { recursive: true });
  return { base, roots };
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

test('destination resolution rejects traversal, unknown roots and stream mismatch', async () => {
  const { roots } = sandbox();
  for (const [key, code] of [
    ['clients/../../etc/VAT', 'path_rejected'],
    ['clients/Acme Ltd/2026/../VAT', 'path_rejected'],
    ['elsewhere/Acme Ltd/2026/VAT', 'root_not_allowed'],
    ['clients/Acme Ltd/2026/Payroll', 'destination_missing']
  ]) {
    await assert.rejects(paths.resolveDestination(roots, key, 'a.pdf', 'client'), (e) => e.code === code, key);
  }
  await assert.rejects(paths.resolveDestination(roots, 'private/Personal/2026', 'a.pdf', 'client'), (e) => e.code === 'stream_mismatch');
  await assert.rejects(paths.resolveDestination(roots, 'clients/Acme Ltd/2026/VAT', '../a.pdf', 'client'), (e) => e.code === 'path_rejected');
  const ok = await paths.resolveDestination(roots, 'clients/Acme Ltd/2026/VAT', 'a.pdf', 'client');
  assert.equal(ok.file, path.join(roots.dest_clients, 'Acme Ltd', '2026', 'VAT', 'a.pdf'));
});

test('symlink escapes are rejected for sources and destinations', async () => {
  const { base, roots } = sandbox();
  const outside = path.join(base, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.pdf'), 'x');
  fs.symlinkSync(path.join(outside, 'secret.pdf'), path.join(roots.intake_client, 'link.pdf'));
  await assert.rejects(paths.resolveSource(roots, 'client', 'link.pdf'), (e) => e.code === 'path_rejected');
  fs.symlinkSync(outside, path.join(roots.dest_clients, 'Evil'));
  fs.mkdirSync(path.join(outside, '2026', 'VAT'), { recursive: true });
  await assert.rejects(paths.resolveDestination(roots, 'clients/Evil/2026/VAT', 'a.pdf', 'client'), (e) => e.code === 'path_rejected');
});

test('roots must be absolute, existing and intake roots may not overlap destinations', async () => {
  const { roots } = sandbox();
  await assert.rejects(paths.validateRootCandidate(roots, 'intake_client', 'relative'), (e) => e.code === 'root_must_be_absolute');
  await assert.rejects(paths.validateRootCandidate(roots, 'bogus', '/tmp'), (e) => e.code === 'root_not_allowed');
  await assert.rejects(paths.validateRootCandidate(roots, 'intake_client', path.join(roots.dest_clients, 'Acme Ltd')), (e) => e.code === 'roots_overlap');
});

test('approved move files without overwriting and is idempotent', async () => {
  const { roots } = sandbox();
  fs.writeFileSync(path.join(roots.intake_client, 'scan.pdf'), 'doc-1');
  const move = { stream: 'client', source_name: 'scan.pdf', content_sha256: sha('doc-1'), destination_key: 'clients/Acme Ltd/2026/VAT', final_filename: '2026-01-02 - Acme Ltd - VAT statement.pdf' };
  assert.equal(await moveApproved(roots, move), 'moved');
  const dest = path.join(roots.dest_clients, 'Acme Ltd', '2026', 'VAT', move.final_filename);
  assert.equal(fs.readFileSync(dest, 'utf8'), 'doc-1');
  assert.equal(fs.existsSync(path.join(roots.intake_client, 'scan.pdf')), false);
  assert.equal(await moveApproved(roots, move), 'moved'); // replay after lost response

  fs.writeFileSync(path.join(roots.intake_client, 'scan2.pdf'), 'doc-2');
  const clash = { ...move, source_name: 'scan2.pdf', content_sha256: sha('doc-2') };
  assert.equal(await moveApproved(roots, clash), 'name_conflict');
  assert.equal(fs.readFileSync(dest, 'utf8'), 'doc-1');
  assert.equal(await moveApproved(roots, { ...clash, final_filename: 'other.pdf', content_sha256: sha('changed') }), 'source_changed');
  assert.equal(await moveApproved(roots, { ...clash, final_filename: 'other.pdf', destination_key: 'clients/Acme Ltd/2027/VAT' }), 'destination_missing');
  assert.equal(fs.existsSync(path.join(roots.dest_clients, 'Acme Ltd', '2027')), false);
});

test('only stable, non-partial supported files are candidates', async () => {
  const { roots } = sandbox();
  const dir = roots.intake_practice;
  fs.writeFileSync(path.join(dir, 'a.pdf'), 'x');
  fs.writeFileSync(path.join(dir, 'b.pdf.download'), 'x');
  fs.writeFileSync(path.join(dir, '.hidden.pdf'), 'x');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(dir, 'a.pdf'), old, old);
  fs.writeFileSync(path.join(dir, 'fresh.pdf'), 'x');
  const found = await stableCandidates(dir, { stableMs: 50 });
  assert.deepEqual(found.map((f) => f.name), ['a.pdf']);
  assert.equal(isCandidateName('~$temp.pdf'), false);
  assert.equal(isCandidateName('Scan.HEIC'), true);
});

test('Ollama must be local and model output is constrained', () => {
  assert.equal(ex.assertLocalOllama('http://127.0.0.1:11434'), 'http://127.0.0.1:11434');
  assert.throws(() => ex.assertLocalOllama('https://api.example.com'), /ollama_must_be_local/);
  assert.throws(() => ex.assertLocalOllama('http://10.0.0.5:11434'), /ollama_must_be_local/);
  const out = ex.normaliseModelOutput({ type_code: 'evil', client_name: 'Acme', issue_date: '2026-13-01x', period_end: '2026-03-31', confidence: 3 }, ['vat_refund']);
  assert.equal(out.typeCode, null);
  assert.deepEqual(out.dates, { period_end: '2026-03-31' });
  assert.equal(out.confidence, 1);
});

test('heuristic fallback finds type, client and UK date with low confidence', () => {
  const config = { types: [{ code: 'vat_refund', label: 'VAT refund', aliases: ['VAT repayment'], allowed_streams: ['client'] }], clientFolders: ['Acme Ltd'] };
  const r = ex.heuristicClassify('HMRC 14 March 2026\nAcme Ltd\nYour VAT repayment', 'client', config);
  assert.equal(r.typeCode, 'vat_refund');
  assert.deepEqual(r.clientCandidates, ['Acme Ltd']);
  assert.equal(r.dates.issue_date, '2026-03-14');
  assert.ok(r.confidence < 0.5);
  assert.equal(ex.firstDate('due 05/04/2026'), '2026-04-05');
});

test('server URL must be HTTPS except localhost', () => {
  assert.equal(validateServer('https://app.xproflow.com/x'), 'https://app.xproflow.com');
  assert.equal(validateServer('http://localhost:3001'), 'http://localhost:3001');
  assert.throws(() => validateServer('http://app.xproflow.com'), /https/);
});

test('OpenAI is used only when chosen and not blocked here; failures fall back locally', async () => {
  const { useOpenAI } = require('../src/agent');
  const cfg = (c) => ({ cloudClassifier: c });
  assert.equal(useOpenAI({ cfg: cfg('allow'), remote: { classifier: 'ollama' } }), false);
  assert.equal(useOpenAI({ cfg: cfg('allow'), remote: {} }), false);
  assert.equal(useOpenAI({ cfg: cfg('block'), remote: { classifier: 'openai' } }), false);
  assert.equal(useOpenAI({ cfg: cfg('allow'), remote: { classifier: 'openai' } }), true);

  const config = { types: [{ code: 'vat_statement', label: 'VAT statement', allowed_streams: ['client'] }], clientFolders: ['Acme Ltd'] };
  const text = 'VAT statement for Acme Ltd dated 14/03/2026';
  const viaCloud = await ex.classifyText(text, 'client', config, null, async () => ({ result: { type_code: 'vat_statement', client_name: 'Acme Ltd', issue_date: '2026-03-14', confidence: 0.9 }, model: 'gpt-4.1-mini' }));
  assert.equal(viaCloud.engine, 'openai:gpt-4.1-mini');
  assert.equal(viaCloud.typeCode, 'vat_statement');
  const bad = await ex.classifyText(text, 'client', config, null, async () => ({ result: { type_code: 'not_a_type' }, model: 'm' }));
  assert.equal(bad.typeCode, null);
  const fellBack = await ex.classifyText(text, 'client', config, null, async () => { throw new Error('api_503_openai_not_set_up'); });
  assert.equal(fellBack.engine, 'heuristic');
  assert.equal(fellBack.typeCode, 'vat_statement');
  const local = await ex.classifyText(text, 'client', config, null, null);
  assert.equal(local.engine, 'heuristic');
});
