import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1360, height: 900 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const mutate = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); (${fn})(s); localStorage.setItem('pp.demo', JSON.stringify(s)); })()`);
// a client folder in OneDrive, linked to client C1 by path only (as links were before ids were kept)
await mutate(`(s) => {
  s.files = (s.files || []).filter((f) => !f.path.startsWith('Clients/'));
  const at = new Date().toISOString();
  s.files.push({ id: 'fx1', name: 'Engagement letter.pdf', path: 'Clients/Acme Ltd/Engagement letter.pdf', size: 1200, at });
  s.files.push({ id: 'fx2', name: 'Notes.txt', path: 'Clients/Bravo/Notes.txt', size: 100, at });
  const l = s.lists.find((x) => x.displayName === 'PP Clients');
  const rows = l.items || l.rows;
  for (const r of rows) { const f = r.fields || r; if (f.Key === 'C1') { f.OneDriveFolder = 'Clients/Acme Ltd'; delete f.OneDriveFolderId; f.Email = 'jo@brightbakes.example'; } if (f.Key === 'C2') f.Email = 'sam@leeplumbing.example'; }
}`);
await page.goto(url('#/files?client=C1')); await page.reload(); await page.waitForTimeout(3000);
check('linked folder shows its files', await page.getByText('Engagement letter.pdf').count() > 0);
const storedId = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); const l = s.lists.find((x) => x.displayName === 'PP Clients'); return ((l.items || l.rows).map((r) => r.fields || r).find((f) => f.Key === 'C1') || {}).OneDriveFolderId; });
check('folder id stored for an old link', !!storedId, storedId);

// move it in OneDrive (as dragging it would): same id, new place and name
await mutate(`(s) => {
  for (const f of s.files) if (f.path.startsWith('Clients/Acme Ltd/')) f.path = 'Clients/Archive 2025/Acme Widgets Ltd/' + f.path.slice('Clients/Acme Ltd/'.length);
  for (const k of Object.keys(s.folderIds)) if (k === 'Clients/Acme Ltd' || k.startsWith('Clients/Acme Ltd/')) { s.folderIds['Clients/Archive 2025/Acme Widgets Ltd' + k.slice('Clients/Acme Ltd'.length)] = s.folderIds[k]; delete s.folderIds[k]; }
}`);
await page.reload(); await page.waitForTimeout(4000);
const banner = page.locator('.cf-broken');
check('moved folder flagged on the client', await banner.count() === 1 && /moved or renamed/.test(await banner.innerText()) && /Archive 2025 › Acme Widgets Ltd/.test(await banner.innerText()));
check('no misleading "empty folder"', await page.getByText('This folder is empty').count() === 0);
check('sidebar marks the client', (await page.locator('.fh-client.is-broken').count()) === 1 && /Moved in OneDrive/.test(await page.locator('.fh-client.is-broken').innerText()));
await page.screenshot({ path: `${base}/links/moved-client.png`, fullPage: true });
await page.goto(url('#/files')); await page.waitForTimeout(1500);
check('overview lists moved folders with bulk re-link', await page.locator('.fh-broken').count() === 1 && await page.getByRole('button', { name: /Re-link 1 moved folder/ }).count() === 1);
await page.screenshot({ path: `${base}/links/moved-overview.png`, fullPage: true });
await page.goto(url('#/files?client=C1')); await page.waitForTimeout(2500);
await page.waitForSelector('.cf-broken');
await page.getByRole('button', { name: 'Re-link to the new location' }).click(); await page.waitForTimeout(3000);
check('re-linked: files show again at the new place', await page.locator('.cf-broken').count() === 0 && await page.getByText('Engagement letter.pdf').count() > 0 && /Archive 2025 › Acme Widgets Ltd/.test(await page.locator('.cf-where').innerText()));
check('sidebar flag cleared', (await page.locator('.fh-client.is-broken').count()) === 0);

// deleted: not found anywhere
await mutate(`(s) => { s.files = s.files.filter((f) => !f.path.startsWith('Clients/Archive 2025/')); }`);
await page.reload(); await page.waitForTimeout(4000);
check('deleted folder flagged, asks to choose again', /isn't in OneDrive/.test(await page.locator('.cf-broken').innerText()) && await page.getByRole('button', { name: 'Choose the folder' }).count() === 1);
await page.screenshot({ path: `${base}/links/missing.png`, fullPage: false });

// Email: From clients
await page.goto(url('#/comms')); await page.waitForTimeout(3000);
const inboxClients = await page.locator('.mail-row.client').count();
await page.getByRole('button', { name: 'From clients' }).click(); await page.waitForTimeout(2500);
const rows = await page.locator('.mail-rows .mail-row').count();
const chips = await page.locator('.mail-rows .mail-row .chip.blue').count();
check('From clients lists only client emails', rows > 0 && rows === chips, `${rows} rows, inbox page had ${inboxClients} client emails`);
const head = await page.locator('.mail-list-title .muted').innerText();
check('says where it looked', /every folder except Sent, Drafts, Deleted and Junk/.test(head), head);
const opts = await page.locator('select.mail-client-pick option').allInnerTexts();
check('client filter lists the clients', opts.length >= 2, opts.join(' | '));
if (opts.length >= 2) { await page.locator('select.mail-client-pick').selectOption({ index: 1 }); await page.waitForTimeout(300); }
const one = await page.locator('.mail-rows .mail-row .chip.blue').allInnerTexts();
check('filtering to one client', one.length > 0 && new Set(one).size === 1, one[0]);
await page.locator('.mail-rows .mail-row').first().click(); await page.waitForTimeout(1500);
check('reading a client email works', await page.locator('iframe.mail-frame').count() === 1);
await page.screenshot({ path: `${base}/links/client-mail.png`, fullPage: false });
await page.goto(url('#/comms?view=clients')); await page.reload(); await page.waitForTimeout(3000);
check('a link can open the list directly', (await page.locator('.mail-clients-view button[aria-current=page]').count()) === 1);
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(600);
check('phone: no sideways scroll', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
