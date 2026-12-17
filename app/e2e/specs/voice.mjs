// Voice in letters and emails: dictating, drafting from voice, cancelling, a denied microphone, a failed transcription and a late answer.
import { launch, url, base } from '../harness.mjs';
const { b, ctx, page, errs } = await launch({
  viewport: { width: 1360, height: 950 }, permissions: ['microphone'],
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  // count microphone tracks so we can check they're released
  init: () => {
    window.__tracks = [];
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (window.__denyMic) throw new DOMException('Permission denied', 'NotAllowedError');
      const s = await orig(c); window.__tracks.push(...s.getTracks()); return s;
    };
  },
});
await page.goto(url('#/plan'), { waitUntil: 'load' });
await page.waitForTimeout(2000);

const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`); };
const demo = (o) => page.evaluate((o) => { window.__ppVoiceDemo = o; window.__denyMic = false; }, o);
const liveTracks = () => page.evaluate(() => window.__tracks.filter((t) => t.readyState === 'live').length);
const body = page.locator('textarea.doc-body');
const subject = page.locator('.doc-subject');
const status = page.locator('.voice-status');
const record = async (mode, ms = 1500) => {
  await page.getByRole('button', { name: mode, exact: true }).click();
  await page.getByText(/Listening/).waitFor({ timeout: 8000 });
  await page.waitForTimeout(ms);
  await page.locator('.voice-status').getByRole('button', { name: 'Stop' }).click();
};
const idle = () => page.waitForFunction(() => !document.querySelector('.voice-status') || document.querySelector('.voice-status.error'), null, { timeout: 15000 });

// clients from the demo data (two with an address and email)
const keys = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem('pp.demo') || '{}');
  const l = (d.lists || []).find((x) => x.displayName === 'PP Clients');
  const items = (l && (l.items || l.rows)) || [];
  return items.map((i) => i.fields || i).filter((f) => f.Key && f.Status !== 'Archived').sort((a, b) => (b.Email ? 1 : 0) - (a.Email ? 1 : 0)).map((f) => [f.Key, f.Title]);
});
const [[A, nameA], [B]] = keys;
console.log('clients', A, B, keys.length);

// 1. from the client record to a new email
await page.goto(url(`#/clients/${encodeURIComponent(A)}/comms`)); await page.waitForTimeout(2000);
await page.getByRole('link', { name: 'New email' }).first().click(); await page.waitForTimeout(1500);
check('client record opens the email composer', await body.count() === 1 && /comms\/new/.test(page.url()));
const toBefore = await page.locator('input[type=email]').inputValue();

// 2. voice draft into a blank email
await demo({});
await record('Draft from voice');
await page.screenshot({ path: `${base}/voice/writing.png`, fullPage: false });
await idle(); await page.waitForTimeout(300);
const subj = await subject.inputValue(); const b1 = await body.inputValue();
check('blank email: draft applied with subject and body', subj.includes('November bank statements') && /van/.test(b1) && /Friday/.test(b1), subj);
check('blank email: review notes shown', await page.locator('.voice-note').count() === 1);
check('recipient unchanged', (await page.locator('input[type=email]').inputValue()) === toBefore);
check('microphone released after recording', (await liveTracks()) === 0);
await page.screenshot({ path: `${base}/voice/blank-email-drafted.png`, fullPage: true });
await page.locator('.voice-note').getByRole('button', { name: 'OK' }).click();

// 3. dictate into the existing email at the cursor; subject left alone; native undo takes it back
const before = await body.inputValue();
const cut = before.indexOf('\n\n') ; // after the greeting line
await body.click(); await body.evaluate((el, at) => { el.focus(); el.setSelectionRange(at, at); }, cut);
await demo({ transcript: 'um just a quick note to say thanks for the documents last week' });
await record('Dictate');
await idle(); await page.waitForTimeout(300);
const after = await body.inputValue();
check('dictation inserted at the cursor', after.startsWith(before.slice(0, cut) + ' Just a quick note') && after.endsWith(before.slice(cut)), JSON.stringify(after.slice(0, 80)));
check('dictation leaves the subject alone', (await subject.inputValue()) === subj);
await body.focus(); await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
check('Ctrl+Z undoes the dictation', (await body.inputValue()) === before);

// 4. dictate over a deliberate selection
await body.evaluate((el) => { const i = el.value.indexOf('November'); el.focus(); el.setSelectionRange(i, i + 'November'.length); });
await demo({ transcript: 'december' });
await record('Dictate', 800); await idle(); await page.waitForTimeout(300);
const sel = await body.inputValue();
check('dictation replaces the selection', /December\.? bank statements/.test(sel) && !sel.slice(0, 400).includes('November bank statements'), JSON.stringify(sel.slice(0, 160)));

// 5. voice draft into an existing email: proposal first, discard keeps it, replace applies
const existing = await body.inputValue();
await demo({});
await record('Draft from voice'); await idle(); await page.waitForTimeout(300);
check('existing email: proposal shown, text untouched', await page.locator('.voice-proposal').count() === 1 && (await body.inputValue()) === existing);
await page.screenshot({ path: `${base}/voice/proposal.png`, fullPage: true });
await page.getByRole('button', { name: 'Discard' }).click();
check('discard keeps the draft', (await body.inputValue()) === existing && await page.locator('.voice-proposal').count() === 0);
await record('Draft from voice'); await idle(); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Replace the email' }).click(); await page.waitForTimeout(300);
const replaced = await body.inputValue();
check('replace applies the proposed draft', replaced !== existing && /finance agreement/.test(replaced));
await page.getByRole('button', { name: 'Undo AI change' }).click(); await page.waitForTimeout(200);
check('Undo AI change brings the old text back', (await body.inputValue()) === existing);

// 6. name mismatch is flagged and the recipient stays
await demo({ named: 'Tom Baker' });
await record('Draft from voice'); await idle(); await page.waitForTimeout(300);
check('mismatch flagged in the proposal', (await page.locator('.voice-proposal .warn-text').innerText()).includes('Tom Baker'));
await page.getByRole('button', { name: 'Replace the email' }).click(); await page.waitForTimeout(200);
check('mismatch stays visible after applying; recipient unchanged', await page.locator('.voice-note.warn').count() === 1 && (await page.locator('input[type=email]').inputValue()) === toBefore);
await page.screenshot({ path: `${base}/voice/mismatch.png`, fullPage: true });
await page.locator('.voice-note').getByRole('button', { name: 'OK' }).click();

// 7. cancel while processing
const keep = await body.inputValue();
await demo({ delayMs: 3000 });
await record('Dictate', 800);
await page.getByText('Transcribing…').waitFor();
await page.locator('.voice-status').getByRole('button', { name: 'Cancel' }).click();
await page.waitForTimeout(4500);
check('cancel during processing leaves the draft as it was', (await body.inputValue()) === keep && await status.count() === 0);

// 8. cancel while recording releases the mic
await demo({});
await page.getByRole('button', { name: 'Dictate', exact: true }).click(); await page.getByText(/Listening/).waitFor();
check('microphone live while recording', (await liveTracks()) === 1);
await page.screenshot({ path: `${base}/voice/recording.png`, fullPage: false });
await page.locator('.voice-status').getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300);
check('cancel while recording releases the microphone', (await liveTracks()) === 0 && (await body.inputValue()) === keep);

// 9. transcription failure, then Try again
await demo({ fail: 'transcribe' });
await record('Dictate', 800); await idle();
const errText = await page.locator('.voice-status.error').innerText();
check('transcription failure explained, draft intact', /Transcription failed/.test(errText) && /hasn't been changed/.test(errText) && (await body.inputValue()) === keep, errText.replace(/\n/g, ' '));
await page.screenshot({ path: `${base}/voice/failed.png`, fullPage: false });
await demo({ transcript: 'one more line' });
await page.getByRole('button', { name: 'Try again' }).click(); await idle(); await page.waitForTimeout(300);
check('Try again reuses the recording and succeeds', (await body.inputValue()).includes('One more line'));

// 10. microphone refused
await page.evaluate(() => { window.__denyMic = true; });
await page.getByRole('button', { name: 'Dictate', exact: true }).click(); await page.waitForTimeout(500);
const denied = await page.locator('.voice-status.error').innerText();
check('denied microphone explains how to allow it', /address bar/.test(denied), denied.replace(/\n/g, ' '));
await page.screenshot({ path: `${base}/voice/denied.png`, fullPage: false });
await page.locator('.voice-status').getByRole('button', { name: 'Close' }).click();

// 11. a slow answer can't land in another client's draft
await page.goto(url(`#/comms/new?kind=email&client=${encodeURIComponent(A)}`)); await page.waitForTimeout(1500);
await demo({ delayMs: 2500 });
await record('Draft from voice', 800);
await page.getByText('Transcribing…').waitFor();
await page.goto(url(`#/comms/new?kind=email&client=${encodeURIComponent(B)}`)); await page.waitForTimeout(6000);
check('navigating to another client mid-processing: nothing lands there', (await body.inputValue()) === '' && (await subject.inputValue()) === '' && await page.locator('.voice-proposal').count() === 0);
check('microphone released after navigating away', (await liveTracks()) === 0);
// switching the client inside the same new draft
await demo({ delayMs: 2500 });
await record('Draft from voice', 800);
await page.getByText('Transcribing…').waitFor();
await page.getByRole('combobox', { name: 'Client' }).fill(nameA); await page.getByRole('option', { name: nameA }).first().click(); await page.waitForTimeout(6000);
check('changing the client mid-processing: answer dropped with a note', (await body.inputValue()) === '' && (await page.locator('.voice-note').innerText()).includes('client changed'));

// 12. a letter from voice, with its template parts untouched
await page.goto(url(`#/clients/${encodeURIComponent(A)}/comms`)); await page.waitForTimeout(1500);
await page.getByRole('link', { name: 'New letter' }).first().click(); await page.waitForTimeout(1500);
const addr = await page.locator('textarea.doc-address').inputValue();
const greet = await page.locator('.doc-field', { hasText: 'Greeting' }).locator('input').inputValue();
const signoff = await page.locator('.doc-signoff input').inputValue();
await demo({});
await record('Draft from voice'); await idle(); await page.waitForTimeout(300);
const lb = await body.inputValue();
check('letter: body drafted, no greeting or sign-off inside it', /finance agreement/.test(lb) && !/^Hi |^Dear /.test(lb) && !/Many thanks/.test(lb));
check('letter: address, greeting and sign-off from the template unchanged', addr === await page.locator('textarea.doc-address').inputValue() && greet === await page.locator('.doc-field', { hasText: 'Greeting' }).locator('input').inputValue() && signoff === await page.locator('.doc-signoff input').inputValue() && addr.length > 0);
check('letter: subject line filled', (await page.locator('textarea.doc-subject').inputValue()).length > 0);
await page.screenshot({ path: `${base}/voice/letter.png`, fullPage: true });

// 13. dark theme and phone width
await page.evaluate(() => localStorage.setItem('pp.theme', 'dark')); await page.reload(); await page.waitForTimeout(2000);
await demo({}); await record('Draft from voice'); await idle(); await page.waitForTimeout(300);
await page.screenshot({ path: `${base}/voice/proposal-dark.png`, fullPage: true });
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
await page.screenshot({ path: `${base}/voice/phone.png`, fullPage: true });
check('no sideways scroll at phone width', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
await page.evaluate(() => localStorage.setItem('pp.theme', 'light'));
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
