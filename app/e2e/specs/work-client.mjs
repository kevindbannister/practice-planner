// Work mode keeps the client you chose: switching back into Work doesn't jump to the client of the last page you
// were on, and typing part of a name doesn't switch client until you pick one.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });
const hash = () => page.evaluate(() => location.hash);
const stored = () => page.evaluate(() => localStorage.getItem('pp.work.client'));

await page.goto(url('#/home')); await page.waitForTimeout(2000);
// a client whose name starts another client's name ("Brown" and "Brown & Co")
await page.evaluate(() => {
  const l = window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Clients');
  l.items.push({ id: String(l.nextItem++), fields: { Key: 'C9', Title: 'Brown', Kind: 'Individual', Status: 'active' } });
  localStorage.setItem('pp.demo', JSON.stringify(window.__fakeGraph.state));
});
await page.reload(); await page.waitForTimeout(2000);

await page.getByTitle(/Switch to Work/).first().click(); await page.waitForTimeout(800);
check('no question box on the way in', (await page.getByRole('dialog').count()) === 0);
await page.locator('.wc-focus').click(); await page.locator('#wc-client').fill('Acme Ltd'); await page.locator('#wc-client').press('Enter'); await page.waitForTimeout(800);
await page.locator('.wc-tools a', { hasText: 'Working papers' }).first().click(); await page.waitForTimeout(1200);
check('picked Acme: its working papers open', (await hash()).startsWith('#/papers/C1'));

// choose another client on Work home, then go to Practice and come back
await page.goto(url('#/work')); await page.waitForTimeout(1200);
await page.locator('.wc-focus').click();
await page.locator('#wc-client').pressSequentially('Brown');
await page.waitForTimeout(400);
check('typing "Brown" does not switch client on its own', await stored() === 'C1');
await page.locator('#wc-client').pressSequentially(' & Co'); await page.locator('#wc-client').press('Enter'); await page.waitForTimeout(800);
check('Enter on the full name switches to Brown & Co', await stored() === 'C2');
await page.locator('.wc-tools a', { hasText: 'Working papers' }).first().click(); await page.waitForTimeout(1000);
check('working papers for Brown & Co', (await hash()).startsWith('#/papers/C2'), await hash());
await page.goto(url('#/work')); await page.waitForTimeout(800);
await page.locator('.wc-focus').click();
await page.locator('#wc-client').fill('Cole Trading'); await page.locator('#wc-client').press('Enter'); await page.waitForTimeout(800);
check('changed to Cole Trading', await stored() === 'C3');
// the last Work page on record is Brown & Co's papers: put it back there, as when Work was left from that page
await page.evaluate(() => { location.hash = '#/papers/C2'; }); await page.waitForTimeout(800);
await page.evaluate(() => localStorage.setItem('pp.work.client', 'C3'));
await page.goto(url('#/home')); await page.waitForTimeout(1200);
await page.getByTitle(/Switch to Work/).first().click(); await page.waitForTimeout(1500);
check('back into Work: still Cole Trading, not Brown & Co', (await hash()).startsWith('#/papers/C3') && await stored() === 'C3', `${await hash()} ${await stored()}`);
check('page header shows Cole Trading', (await page.locator('.paper-top h1').innerText()) === 'Cole Trading');

// opening a client's page directly still makes them the client
await page.goto(url('#/papers/C1')); await page.waitForTimeout(1200);
check('opening Acme\'s papers directly makes Acme the client', await stored() === 'C1');
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
