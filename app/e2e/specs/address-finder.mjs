import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1360, height: 900 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const field = (key, f) => page.evaluate(([k, f]) => { const s = JSON.parse(localStorage.getItem('pp.demo')); const l = s.lists.find((x) => x.displayName === 'PP Clients'); return ((l.items || l.rows).map((r) => r.fields || r).find((x) => x.Key === k) || {})[f]; }, [key, f]);
const keyOf = (t) => page.evaluate((t) => { const s = JSON.parse(localStorage.getItem('pp.demo')); const l = s.lists.find((x) => x.displayName === 'PP Clients'); return (l.items || l.rows).map((r) => r.fields || r).find((f) => f.Title === t).Key; }, t);

// 1. Settings › Client details, Address only
await page.goto(url('#/settings/client-details')); await page.waitForTimeout(2500);
await page.locator('.cd-chips button', { hasText: 'Address' }).click(); await page.waitForTimeout(300);
const row = page.locator('.cd-row').first();
const who = (await row.locator('.cd-client strong').innerText()).trim();
const key = await keyOf(who);
const pc = row.locator('input[aria-label$=": postcode"]');
check('postcode box and Find button shown', await pc.count() === 1 && await row.getByRole('button', { name: 'Find address' }).count() === 1);
await pc.fill('nope'); await pc.press('Enter'); await page.waitForTimeout(300);
check('bad postcode explained', /doesn't look like a UK postcode/.test(await row.locator('.addr-note').innerText()));
check('Enter in the postcode box doesn\'t save the client', (await field(key, 'RegisteredOffice') || await field(key, 'HomeAddress') || '') === '');
await pc.fill('zz1 1zz'); await pc.press('Enter'); await page.waitForTimeout(800);
const nf = await row.locator('.addr-note').innerText();
check('postcode with no addresses explained, offers to add it', /No addresses found for ZZ1 1ZZ/.test(nf) && /Add ZZ1 1ZZ to the address/.test(nf), nf);
await pc.fill('ab12cd'); await pc.press('Enter'); await page.waitForTimeout(800);
check('postcode tidied', await pc.inputValue() === 'AB1 2CD');
const list = row.locator('.addr-pick');
check('list of addresses offered', await list.count() === 1 && (await list.locator('button').count()) >= 5);
check('first address has focus for the keyboard', await page.evaluate(() => document.activeElement?.closest('.addr-pick') !== null && document.activeElement.textContent.startsWith('1 Example')));
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
check('arrow keys move without choosing', await row.locator('.addr-pick').count() === 1 && await page.evaluate(() => document.activeElement?.textContent) === 'Flat A, 3 Example Street, Demotown');
await page.screenshot({ path: `${base}/addr/list.png`, fullPage: false });
await page.keyboard.press('Enter'); await page.waitForTimeout(300);
const box = row.locator('textarea.addr-box');
check('Enter chooses and fills the address box', await box.inputValue() === 'Flat A, 3 Example Street, Demotown, AB1 2CD', await box.inputValue());
check('list closes, focus in the box to add to it', await row.locator('.addr-pick').count() === 0 && await page.evaluate(() => document.activeElement?.tagName) === 'TEXTAREA');
await row.getByRole('button', { name: /^Save/ }).click(); await page.waitForTimeout(1500);
const kind = await field(key, 'Kind');
const col = kind === 'Ltd' || kind === 'LLP' ? 'RegisteredOffice' : kind === 'Individual' ? 'HomeAddress' : 'TradingAddress';
check('saved to the right field', await field(key, col) === 'Flat A, 3 Example Street, Demotown, AB1 2CD', `${col}: ${await field(key, col)}`);

// "it isn't listed"
const row2 = page.locator('.cd-row').first();
if (await row2.count()) {
  await row2.locator('input[aria-label$=": postcode"]').fill('LS1 4AP'); await row2.getByRole('button', { name: 'Find address' }).click(); await page.waitForTimeout(800);
  await row2.getByRole('button', { name: /It isn't listed/ }).click(); await page.waitForTimeout(300);
  check('"It isn\'t listed" leaves the postcode to type around', await row2.locator('textarea.addr-box').inputValue() === 'LS1 4AP' && await page.evaluate(() => document.activeElement?.tagName) === 'TEXTAREA');
}

// 2. Client page: Addresses card Edit
await page.goto(url(`#/clients/${key}/details`)); await page.waitForTimeout(2500);
// the card itself (a region named by its heading), not the Details column section that holds it and the Contact card
const card = page.getByRole('region', { name: 'Addresses', exact: true });
check('client page shows the saved address', /Flat A, 3 Example Street/.test(await card.innerText()));
await card.getByRole('button', { name: 'Edit' }).click(); await page.waitForTimeout(400);
const pcs = card.locator('input[aria-label$=": postcode"]');
check('each address in the edit form has a finder', (await pcs.count()) >= 2);
check('finder starts from the postcode already held', await pcs.first().inputValue() === 'AB1 2CD', await pcs.first().inputValue());
await pcs.nth(1).fill('M1 1AE'); await pcs.nth(1).press('Enter'); await page.waitForTimeout(800);
await card.locator('.addr-pick button').first().click(); await page.waitForTimeout(200);
await page.screenshot({ path: `${base}/addr/client-edit.png`, fullPage: false });
await card.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(1500);
check('second address saved from the card', /1 Example Street, Demotown, M1 1AE/.test(await card.innerText()));

// 3. Client page: the + on an empty address
await page.goto(url('#/clients')); await page.waitForTimeout(1500);
const keys = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); const l = s.lists.find((x) => x.displayName === 'PP Clients'); return (l.items || l.rows).map((r) => r.fields || r).filter((f) => !f.HomeAddress && !f.TradingAddress && !f.RegisteredOffice).map((f) => f.Key); });
if (keys.length) {
  await page.goto(url(`#/clients/${keys[0]}/details`)); await page.waitForTimeout(2500);
  const c2 = page.getByRole('region', { name: 'Addresses', exact: true });
  await c2.locator('button[aria-label^="Add "]').first().click(); await page.waitForTimeout(300);
  check('the + opens the finder with the postcode box focused', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '').then((l) => / postcode$/.test(l)));
  await page.keyboard.type('EH1 1YZ'); await page.keyboard.press('Enter'); await page.waitForTimeout(800);
  await c2.locator('.addr-pick button').nth(1).click(); await page.waitForTimeout(200);
  await c2.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(1500);
  check('added from the +', /2 Example Street, Demotown, EH1 1YZ/.test(await c2.innerText()));
} else check('client with no address for the + test', false);

await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url('#/settings/client-details')); await page.waitForTimeout(2000);
const any = page.locator('input[aria-label$=": postcode"]').first();
if (await any.count()) { await any.scrollIntoViewIfNeeded(); await any.fill('AB1 2CD'); await any.press('Enter'); await page.waitForTimeout(800); }
await page.screenshot({ path: `${base}/addr/phone-list.png`, fullPage: false });
check('phone: no sideways scroll', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
await page.screenshot({ path: `${base}/addr/phone.png`, fullPage: false });
await page.setViewportSize({ width: 1360, height: 900 }); await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(url('#/settings/client-details')); await page.waitForTimeout(2000);
const d = page.locator('input[aria-label$=": postcode"]').first(); if (await d.count()) { await d.fill('AB1 2CD'); await d.press('Enter'); await page.waitForTimeout(800); await d.scrollIntoViewIfNeeded(); }
await page.screenshot({ path: `${base}/addr/dark.png`, fullPage: false });
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
