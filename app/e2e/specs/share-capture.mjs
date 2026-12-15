// Sharing to XProFlow from a phone: what the service worker kept is shown with a suggested client and meeting, then saved to a
// meeting (files into SharePoint), to the notes inbox, or turned into a task.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 390, height: 844 });

await page.goto(url('#/home')); await page.waitForTimeout(2000);
// a meeting half an hour ago, so it is suggested
const seeded = await page.evaluate(() => {
  const g = window.__fakeGraph; const list = (n) => g.state.lists.find((x) => x.displayName === n);
  const c = list('PP Clients').items.map((i) => i.fields).filter((f) => f.Status !== 'Archived')[1];
  const d = new Date(Date.now() - 30 * 60000); const p = (n) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  const ml = list('PP Meetings'); const now = new Date().toISOString();
  ml.items.push({ id: String(ml.nextItem++), fields: { Key: 'e2e-share-m', Title: `Tax planning: ${c.Title}`, ClientKey: c.Key, Kind: 'video', Template: 'tax-planning', Status: 'planned', When: when, Minutes: 45, Agenda: '[]', Decisions: '[]', Actions: '[]', Created: now, Modified: now } });
  localStorage.setItem('pp.demo', JSON.stringify(g.state));
  return { client: c.Key, title: c.Title };
});
await page.reload(); await page.waitForTimeout(2000);

const share = (id, meta, files = []) => page.evaluate(async ({ id, meta, files }) => {
  const c = await caches.open('xproflow-share');
  for (let i = 0; i < files.length; i++) await c.put(`/share/${id}/file/${i}`, new Response(new Uint8Array(files[i].bytes), { headers: { 'Content-Type': files[i].type } }));
  await c.put(`/share/${id}/meta`, new Response(JSON.stringify({ id, at: new Date().toISOString(), skipped: [], url: '', files: files.map((f) => ({ name: f.name, type: f.type, size: f.bytes.length })), ...meta })));
}, { id, meta, files });
const png = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 255, 255, 63, 0, 5, 254, 2, 254, 167, 53, 129, 132, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];

// 1. photos of handwritten notes, saved to the suggested meeting
await share('shareone', { title: '', text: '' }, [{ name: 'Notes_241215.png', type: 'image/png', bytes: png }, { name: 'Notes p2.png', type: 'image/png', bytes: png }]);
await page.goto(url('#/comms/share/shareone')); await page.waitForTimeout(2500);
check('the save screen opens with the shared photos', await page.locator('.share-files img').count() === 2);
check('the title comes from the file name', await page.getByLabel('Title').inputValue() === 'Notes 241215');
check('the meeting happening now is suggested', /You have a meeting with .+ at \d\d:\d\d/.test(await page.locator('.share-hint').innerText().catch(() => '')));
check('the client and meeting are chosen for you', await page.getByLabel('Client').inputValue() === seeded.client && await page.getByLabel('Meeting').inputValue() === 'e2e-share-m');
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/share-capture-phone.png`, fullPage: true });
await page.getByRole('button', { name: 'Save to the meeting' }).click(); await page.waitForTimeout(2500);
check('it says it is saved', await page.getByRole('heading', { name: 'Saved' }).count() === 1);
const st = await page.evaluate(async () => ({
  files: (window.__fakeGraph.state.files || []).map((f) => f.path).filter((p) => p.startsWith('@site/')),
  notes: window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Meeting Notes').items.map((i) => i.fields),
  left: (await (await caches.open('xproflow-share')).keys()).map((r) => new URL(r.url).pathname),
}));
const n1 = st.notes.find((n) => n.MeetingKey === 'e2e-share-m');
check('one note with both photos, from the phone', !!n1 && n1.Source === 'share' && JSON.parse(n1.Files).length === 2 && n1.Status === 'filed');
check('the photos are in the meeting\'s folder', st.files.some((p) => /\/\d{4}-\d{2}-\d{2} Tax planning\/Notes_241215\.png$/.test(p)) && st.files.some((p) => p.endsWith('/Notes p2.png')), st.files.join(' | '));
check('nothing is left on the phone once saved', !st.left.some((p) => p.startsWith('/share/shareone/')));
await page.getByRole('link', { name: 'Open the meeting' }).click(); await page.waitForTimeout(2000);
check('the meeting shows the shared note', await page.locator('section[aria-labelledby="mn-h"] .mn-item', { hasText: 'Notes 241215' }).count() === 1);

// 2. a PDF into the inbox for later
await share('sharetwo', { title: 'Samsung Notes', text: '' }, [{ name: 'Board meeting.pdf', type: 'application/pdf', bytes: [37, 80, 68, 70, 45, 49, 46, 52] }]);
await page.goto(url('#/comms/share/sharetwo')); await page.waitForTimeout(2500);
await page.locator('.share-where').getByRole('button', { name: 'Inbox', exact: true }).click();
await page.getByRole('button', { name: 'Save to the inbox' }).click(); await page.waitForTimeout(2000);
await page.getByRole('link', { name: 'Open the inbox' }).click(); await page.waitForTimeout(1500);
check('the inbox has it', await page.locator('.mn-item', { hasText: 'Samsung Notes' }).count() === 1);
check('its file waits in the Inbox folder', await page.evaluate(() => (window.__fakeGraph.state.files || []).some((f) => f.path === '@site/Client meeting notes/Inbox/Board meeting.pdf')));

// 3. a link becomes a task
await share('sharethree', { title: 'HMRC guidance', text: 'Read this before the meeting', url: 'https://www.gov.uk/guidance/x' });
await page.goto(url('#/comms/share/sharethree')); await page.waitForTimeout(2500);
check('shared text and link are shown', (await page.getByLabel('Text').inputValue()).includes('https://www.gov.uk/guidance/x'));
await page.locator('.share-where').getByRole('button', { name: 'Task', exact: true }).click();
await page.getByRole('button', { name: 'Make a task' }).click(); await page.waitForTimeout(1500);
check('a new task opens with the title', await page.getByLabel('What needs doing').inputValue().catch(() => '') === 'HMRC guidance');

// 4. a share that couldn't be kept, and one that waits
await page.goto(url('#/comms/share/failed')); await page.waitForTimeout(1500);
check('a failed share says so', await page.getByRole('heading', { name: 'Nothing to save' }).count() === 1);
await share('sharefour', { title: 'Offline note', text: 'written on the train' });
await page.goto(url('#/comms/notes')); await page.waitForTimeout(2000);
check('the inbox points to shares not saved yet', await page.getByRole('link', { name: 'Offline note' }).count() === 1);

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
