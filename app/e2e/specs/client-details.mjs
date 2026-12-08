import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1360, height: 900 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const client = (key) => page.evaluate((k) => { const s = JSON.parse(localStorage.getItem('pp.demo')); const l = s.lists.find((x) => x.displayName === 'PP Clients'); return (l.items || l.rows).map((r) => r.fields || r).find((f) => f.Key === k); }, key);
await page.goto(url('#/settings')); await page.waitForTimeout(2000);
check('listed on the settings overview', await page.getByRole('link', { name: /Client details/ }).count() > 0);
await page.goto(url('#/settings/client-details')); await page.waitForTimeout(2500);
const summary = await page.locator('.cd-summary').innerText();
check('summary of clients with gaps', /of \d+ clients have something to fill in/.test(summary), summary);
const chips = await page.locator('.cd-chips button').allInnerTexts();
check('a chip per missing item with counts', chips.length > 2, chips.join(' | ').replace(/\n/g, ' '));
await page.screenshot({ path: `${base}/details/overview.png`, fullPage: true });
const firstRow = page.locator('.cd-row').first();
const name = (await firstRow.locator('.cd-client strong').innerText()).trim();
const labels = await firstRow.locator('.cd-label').allInnerTexts();
check('first client shows its gaps', labels.length > 0, `${name}: ${labels.join(', ')}`);
// Year end only
const ye = page.locator('.cd-chips button', { hasText: 'Year end' });
if (await ye.count()) {
  const before = await page.locator('.cd-row').count();
  await ye.click(); await page.waitForTimeout(300);
  const rows = await page.locator('.cd-row').count();
  check('Year end filter shows only that box', (await page.locator('.cd-row .cd-gap').count()) === rows, `${rows} rows (from ${before})`);
  const r = page.locator('.cd-row').first();
  const who = (await r.locator('.cd-client strong').innerText()).trim();
  const key = await page.evaluate((t) => { const s = JSON.parse(localStorage.getItem('pp.demo')); const l = s.lists.find((x) => x.displayName === 'PP Clients'); return (l.items || l.rows).map((r) => r.fields || r).find((f) => f.Title === t).Key; }, who);
  const box = r.locator('input').first();
  await box.fill('soon'); await page.waitForTimeout(150);
  check('bad year end explained and blocked', /day and month/.test(await r.locator('.cd-hint').innerText()) && await r.getByRole('button', { name: 'Save' }).isDisabled());
  await box.fill('31/12'); await page.waitForTimeout(150);
  check('year end read back in words', /31 December/.test(await r.locator('.cd-hint').innerText()));
  await box.press('Enter'); await page.waitForTimeout(1500);
  check('Enter saves as MM-DD', (await client(key)).YearEnd === '12-31', JSON.stringify((await client(key)).YearEnd));
  check('saved client drops off the year-end list', (await page.locator('.cd-row').count()) === rows - 1 && !(await page.locator('.cd-row .cd-client strong').allInnerTexts()).includes(who));
  check('focus moves to the next client', await page.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Year end');
  check('confirmation shown', /Saved year end for/.test(await page.locator('.cd-msg').innerText()));
}
// back to everything: fill an email and a mobile on one client, save both
await page.locator('.cd-chips button').first().click(); await page.waitForTimeout(300);
const row = page.locator('.cd-row').filter({ has: page.locator('input[aria-label=Email]') }).first();
if (await row.count()) {
  const who = (await row.locator('.cd-client strong').innerText()).trim();
  await row.locator('input[aria-label=Email]').fill('nope'); await page.waitForTimeout(100);
  check('bad email blocked', await row.getByRole('button', { name: /^Save/ }).isDisabled());
  await row.locator('input[aria-label=Email]').fill('owner@example.com');
  const phone = row.locator('input[aria-label="Mobile or phone"]');
  if (await phone.count()) await phone.fill('07700 900456');
  const label = await row.getByRole('button', { name: /^Save/ }).innerText();
  await row.getByRole('button', { name: /^Save/ }).click(); await page.waitForTimeout(1500);
  const key = await page.evaluate((t) => { const s = JSON.parse(localStorage.getItem('pp.demo')); const l = s.lists.find((x) => x.displayName === 'PP Clients'); return (l.items || l.rows).map((r) => r.fields || r).find((f) => f.Title === t).Key; }, who);
  const c = await client(key);
  check('several boxes saved at once', c.Email === 'owner@example.com' && (!(await phone.count()) || c.Mobile === '07700 900456'), `${label}: ${c.Email} ${c.Mobile}`);
}
// not needed
const r2 = page.locator('.cd-row').first();
const who2 = (await r2.locator('.cd-client strong').innerText()).trim();
const lab2 = (await r2.locator('.cd-label').first().innerText()).trim();
await r2.locator('.cd-skip').first().click(); await page.waitForTimeout(1500);
const still = await page.locator('.cd-row').filter({ hasText: who2 }).locator('.cd-label').allInnerTexts();
check('Not needed stops asking for that item', !still.map((s) => s.trim()).includes(lab2), `${who2}: ${lab2}`);
await page.locator('.cd-what summary').click(); await page.waitForTimeout(200);
check('marked items counted in What\'s checked', /1 marked not needed/.test(await page.locator('.cd-what summary').innerText()));
// turn a check off
const n0 = await page.locator('.cd-chips button').count();
await page.locator('.cd-what label', { hasText: 'Date of birth' }).locator('input').uncheck(); await page.waitForTimeout(1500);
check('turning a check off removes it', !(await page.locator('.cd-chips').innerText()).includes('Date of birth'), `${n0} -> ${await page.locator('.cd-chips button').count()} chips`);
await page.screenshot({ path: `${base}/details/after.png`, fullPage: true });
await page.reload(); await page.waitForTimeout(2500);
check('settings kept after reload', !(await page.locator('.cd-chips').innerText()).includes('Date of birth'));
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(600);
check('phone: no sideways scroll', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
await page.screenshot({ path: `${base}/details/phone.png`, fullPage: false }); await page.locator('.cd-only-pick select').selectOption({ index: 1 }); await page.waitForTimeout(300); check('phone: drop-down picks one item', (await page.locator('.cd-row .cd-gap').count()) === (await page.locator('.cd-row').count())); await page.screenshot({ path: `${base}/details/phone2.png`, fullPage: false });
await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 1360, height: 900 }); await page.waitForTimeout(400);
await page.screenshot({ path: `${base}/details/dark.png`, fullPage: false });
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
