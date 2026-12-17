// Comms › Everything: one list of letters, emails, meetings, calls, documents and notes, with type buttons, filters
// (client, job, status, date), start tiles and the "Needs you" strip.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });

await page.goto(url('#/clients')); await page.waitForTimeout(2000);
const [a, z] = await page.evaluate(() => {
  const cs = window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Clients').items.map((i) => i.fields).filter((f) => f.Status !== 'Archived');
  return [cs[0], cs[1]].map((c) => ({ key: c.Key, title: c.Title }));
});
// a letter draft for one client, an email for another, a meeting still to write up and a note waiting to be filed
await page.evaluate(({ a, z }) => {
  const list = (n) => window.__fakeGraph.state.lists.find((x) => x.displayName === n);
  const now = new Date().toISOString();
  const add = (n, f) => { const l = list(n); l.items.push({ id: String(l.nextItem++), fields: f }); };
  add('PP Communications', { Key: 'CH-L1', Kind: 'letter', Status: 'draft', Subject: 'Zebra letter draft', ClientKey: a.key, Updated: now, Created: now });
  add('PP Communications', { Key: 'CH-E1', Kind: 'email', Status: 'outlook', Subject: 'Yak email sent', ClientKey: z.key, Updated: now, Created: now });
  add('PP Meetings', { Key: 'CH-M1', Kind: 'meeting', Template: 'year-end', Status: 'planned', When: '2026-01-05T10:00', ClientKey: a.key, Agenda: '[]', Actions: '[]', Decisions: '[]' });
  add('PP Meeting Notes', { Key: 'CH-N1', Title: 'Walrus paper notes', Status: 'inbox', Received: now, Source: 'upload' });
  localStorage.setItem('pp.demo', JSON.stringify(window.__fakeGraph.state));
}, { a, z });

await page.goto(url('#/comms/all')); await page.reload(); await page.waitForTimeout(2500);
const body = () => page.locator('body').innerText();
check('the Everything page shows', await page.getByRole('heading', { name: 'Everything', level: 1 }).count() === 1);
check('the Comms menu lists Everything', await page.locator('a[href="#/comms/all"]').count() > 0);
const rows = page.locator('a.ch-row');
const names = async () => (await rows.allInnerTexts()).join('\n');
const n0 = await rows.count();
check('letters, emails, meetings and notes are in one list', /Zebra letter draft/.test(await names()) && /Yak email sent/.test(await names()) && /Walrus paper notes/.test(await names()) && /Year-end accounts review/.test(await names()), String(n0));
check('six start tiles', await page.locator('.ch-start').count() === 6);
check('the letter tile opens a new letter', (await page.locator('.ch-start', { hasText: 'Letter' }).first().getAttribute('href')) === '#/comms/new?kind=letter');
const needs = page.locator('section[aria-label="Needs you"]');
check('needs you: drafts, write-ups and notes to file', /draft/.test(await needs.innerText()) && /write up/.test(await needs.innerText()) && /notes? to file/.test(await needs.innerText()), await needs.innerText());

// type buttons
await page.locator('.ch-kind', { hasText: 'Emails' }).click(); await page.waitForTimeout(300);
check('Emails shows only emails', (await rows.count()) >= 1 && !/Zebra letter draft/.test(await names()) && /Yak email sent/.test(await names()));
await page.locator('.ch-kind', { hasText: /^All/ }).click(); await page.waitForTimeout(300);
check('All shows everything again', await rows.count() === n0);

// filter by client: type and pick
const box = page.locator('input[aria-label="Filter by client"]');
await box.click(); await box.fill(a.title.slice(0, 5)); await page.waitForTimeout(300);
await page.locator('.who-opt', { hasText: a.title }).first().click(); await page.waitForTimeout(400);
check('the client filter keeps only that client', /Zebra letter draft/.test(await names()) && !/Yak email sent/.test(await names()) && !/Walrus/.test(await names()));
check('the job filter opens once a client is chosen', await page.locator('select[aria-label="Job"]').isEnabled());
check('a count of what matches', /\d+ of \d+/.test(await page.locator('.ch-count').innerText()));
check('new things start for the filtered client', (await page.locator('.ch-start', { hasText: 'Email' }).first().getAttribute('href')).includes(`client=${encodeURIComponent(a.key)}`));

// status
await page.locator('select[aria-label="Status"]').selectOption('draft'); await page.waitForTimeout(300);
check('status Drafts keeps the draft letter', (await rows.count()) === 1 && /Zebra letter draft/.test(await names()), await names());
await page.getByRole('button', { name: 'Clear filters' }).first().click(); await page.waitForTimeout(400);
check('Clear filters brings everything back', await rows.count() === n0);
check('the client box is cleared too', (await page.locator('input[aria-label="Filter by client"]').inputValue()) === '');

// needs you strip filters
await needs.locator('button', { hasText: 'file' }).click(); await page.waitForTimeout(300);
check('Needs you › notes to file shows the inbox note', (await rows.count()) === 1 && /Walrus paper notes/.test(await names()));
await needs.locator('button', { hasText: 'file' }).click(); await page.waitForTimeout(300);

// group by client
await page.locator('select[aria-label="Group by"]').selectOption('client'); await page.waitForTimeout(300);
check('group by client heads groups with client names', (await page.locator('.ch-gh').allInnerTexts()).some((t) => t.startsWith(a.title)));

// search
await page.locator('input[type=search][placeholder^="Search subjects"]').fill('yak'); await page.waitForTimeout(300);
check('search narrows the list', (await rows.count()) === 1 && /Yak email sent/.test(await names()));
await page.locator('input[type=search][placeholder^="Search subjects"]').fill('nothing-like-this'); await page.waitForTimeout(300);
check('nothing matching says so', /Nothing matches these filters/.test(await body()));
await page.locator('input[type=search][placeholder^="Search subjects"]').fill(''); await page.waitForTimeout(300);

// the New menu in the side menu
const newBtn = page.getByRole('button', { name: 'New', exact: true }).first();
await newBtn.click(); await page.waitForTimeout(300);
check('New lists letter, email, meeting, call, document, note and receipts', await page.locator('.ch-new-opt').count() === 7);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/comms-home.png` });
await page.locator('.ch-new-opt', { hasText: 'Log a call' }).click(); await page.waitForTimeout(1500);
check('Log a call opens the call page', /#\/comms\/meetings\/new/.test(page.url()));

// a row opens its own page
await page.goto(url('#/comms/all')); await page.waitForTimeout(1500);
await rows.filter({ hasText: 'Zebra letter draft' }).first().click(); await page.waitForTimeout(1500);
check('a letter row opens the letter', /#\/comms\/CH-L1/.test(page.url()), page.url());

// with the menu down the side, New and the views sit in the side menu
await page.evaluate(() => localStorage.setItem('pp.practice.layout', 'side'));
await page.goto(url('#/comms/all')); await page.reload(); await page.waitForTimeout(2000);
check('side menu: New and Waiting on you are in the menu', await page.locator('.jb-menu .ch-new-btn').count() === 1 && /Waiting on you/.test(await page.locator('.jb-menu').innerText()));
await page.locator('.jb-menu button', { hasText: 'Drafts to finish' }).click(); await page.waitForTimeout(300);
check('side menu: Drafts to finish filters the list', (await rows.count()) === 1 && /Zebra letter draft/.test(await names()));
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/comms-home-side.png` });
await page.evaluate(() => localStorage.removeItem('pp.practice.layout'));

// a phone
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('#/comms/all')); await page.waitForTimeout(1500);
const wide = await page.evaluate(() => document.documentElement.scrollWidth);
check('no sideways scroll on a phone', wide <= 392, String(wide));
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/comms-home-phone.png` });

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
