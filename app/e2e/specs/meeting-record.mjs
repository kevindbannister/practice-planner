// Recording a meeting: ask first, record (cut into pieces as it goes), stop, and check the notes it makes before saving
// them into the agenda with tasks for the ticked actions. Also dictating notes under one agenda item.
import { launch, url } from '../harness.mjs';
const { b, page, errs } = await launch({
  viewport: { width: 1440, height: 950 }, permissions: ['microphone'],
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  init: () => {
    window.__tracks = [];
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await orig(c); window.__tracks.push(...s.getTracks()); return s; };
  },
});
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const liveTracks = () => page.evaluate(() => window.__tracks.filter((t) => t.readyState === 'live').length);

await page.goto(url('#/clients'), { waitUntil: 'load' }); await page.waitForTimeout(2000);
const client = await page.evaluate(() => {
  const c = window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Clients').items.map((i) => i.fields).find((f) => f.Status !== 'Archived');
  return { key: c.Key, title: c.Title };
});
// count the transcription requests, and cut pieces every 2 seconds so the pieces can be seen
await page.evaluate(() => {
  window.__ppRecDemo = { pieceMs: 2000 };
  window.__ppVoiceDemo = { delayMs: 200 };
});

await page.goto(url(`#/comms/meetings/new?client=${encodeURIComponent(client.key)}&kind=call&template=call`)); await page.waitForTimeout(2500);
check('the meeting page has the details as rows', await page.locator('.mt-props .mt-prop').count() >= 7);
const clientShown = (await page.locator('.mt-props a.mt-v').innerText().catch(() => '')) || (await page.locator('.mt-props input[aria-label="Client"]').inputValue().catch(() => ''));
check('the client shows by name', clientShown === client.title, clientShown);
const bar = page.locator('section.mr-bar');
check('a Record bar', await bar.getByRole('button', { name: 'Record' }).count() === 1);
await bar.getByRole('button', { name: 'Record' }).click();
check('recording asks first that everyone agreed', /Has everyone agreed to be recorded\?/.test(await bar.innerText()) && /sent to OpenAI to be written out, then deleted/.test(await bar.innerText()));
check('nothing is recording yet', await liveTracks() === 0);
await bar.getByRole('button', { name: 'Everyone agreed, start' }).click();
await page.getByText(/^Recording · /).waitFor({ timeout: 8000 });
check('recording shows a timer and Stop and make notes', await bar.getByRole('button', { name: 'Stop and make notes' }).count() === 1);
check('the microphone is on', await liveTracks() === 1);
check('dictating is off while recording', await page.locator('.mt-mic').first().isDisabled());
await page.waitForTimeout(2600);
await bar.getByRole('button', { name: 'Pause' }).click(); await page.waitForTimeout(300);
check('pause', /^Paused · /.test(await bar.locator('.mr-text strong').innerText()));
await bar.getByRole('button', { name: 'Resume' }).click(); await page.waitForTimeout(1500);
await bar.getByRole('button', { name: 'Stop and make notes' }).click();
await page.locator('section.mr-review').waitFor({ timeout: 15000 });
check('the microphone is released after stopping', await liveTracks() === 0);
const review = page.locator('section.mr-review');
check('the notes are a draft to check', /Nothing is saved, and no tasks are made, until you press Save/.test(await review.innerText()));
check('topics in the order talked about', (await review.getByLabel('Topic 1').inputValue()) !== '' && (await review.getByLabel('Topic 2').inputValue()) === 'Buying a van');
check('actions heard, ticked to make tasks', await review.locator('.mr-action input[type=checkbox]:checked').count() === 2);
check('nothing saved yet', !(await page.evaluate((k) => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Tasks').items.some((i) => String(i.fields.CaptureKey || '').startsWith('mtg:')), client.key)));
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/meeting-record-review.png`, fullPage: true });

// change one thing, untick one action, then save
await review.getByLabel('Topic 2').fill('Buying an electric van');
await review.getByLabel(/^Make a task: Send the P45/).uncheck();
check('the save button counts the tasks', await review.getByRole('button', { name: 'Save notes and 1 task' }).count() === 1);
await review.getByRole('button', { name: 'Save notes and 1 task' }).click(); await page.waitForTimeout(2500);
check('the review closes', await page.locator('section.mr-review').count() === 0);
const agenda = await page.locator('ol.agenda input.agenda-item').evaluateAll((els) => els.map((e) => e.value));
check('the topics are in the agenda', agenda.includes('Buying an electric van'), agenda.join(' | '));
const notes = await page.locator('ol.agenda textarea').evaluateAll((els) => els.map((e) => e.value).join('\n'));
check('with their notes', /£32k electric van/.test(notes));
check('the summary and actions are filled in', /new starter/.test(await page.getByLabel('Summary', { exact: true }).inputValue()) && await page.getByLabel('Action 2').inputValue() === 'Send the P45 for Tom');
const tasks = await page.evaluate(() => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Tasks').items.map((i) => i.fields).filter((f) => String(f.CaptureKey || '').startsWith('mtg:')).map((f) => f.Title));
check('one task made, for the ticked action only', tasks.length === 1 && /Add Tom to January payroll/.test(tasks[0]), tasks.join(' | '));
check('says the recording isn\'t kept', /The recording isn't kept/.test(await page.locator('body').innerText()));
const saved = await page.evaluate(() => JSON.stringify(window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Meetings').items.at(-1).fields));
check('the meeting is marked done and has no transcript in it', /"Status":"done"/.test(saved) && !/so Tom starts|transcript/i.test(saved));

// dictating notes under one item
await page.locator('.mt-mic').first().click();
await page.getByText(/Listening/).waitFor({ timeout: 8000 }); await page.waitForTimeout(1200);
await page.locator('.voice-status').getByRole('button', { name: 'Stop' }).click(); await page.waitForTimeout(2000);
const first = await page.locator('ol.agenda textarea').first().inputValue();
check('dictation is added under that item', /Chase the client for their november bank statements/i.test(first), first.slice(-120));
check('the microphone is released after dictating', await liveTracks() === 0);

// discarding a recording leaves nothing
await page.locator('section.mr-bar').getByRole('button', { name: 'Record' }).click();
await page.getByRole('button', { name: 'Everyone agreed, start' }).click();
await page.getByText(/^Recording · /).waitFor({ timeout: 8000 }); await page.waitForTimeout(800);
page.once('dialog', (d) => d.accept());
await page.locator('section.mr-bar').getByRole('button', { name: 'Discard' }).click(); await page.waitForTimeout(500);
check('discarding stops the microphone and goes back to Record', await liveTracks() === 0 && await page.locator('section.mr-bar').getByRole('button', { name: 'Record' }).count() === 1);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/meeting-record-page.png` });

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
