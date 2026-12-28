// With the menu down the left: hovering an item opens its page list beside the rail. It must match the list the page
// itself shows (views as buttons, then the other pages), not an older plain list.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 900 });
await page.goto(url('#/home')); await page.waitForTimeout(1500);
await page.evaluate(() => localStorage.setItem('pp.rail', '1')); await page.reload(); await page.waitForTimeout(2500);
const btnText = (sel) => page.locator(sel).allInnerTexts().then((a) => a.map((t) => t.trim()).join('|'));
for (const [label, to] of [['Jobs', '#/jobs'], ['Tasks', '#/plan/tasks'], ['Plan', '#/plan/today'], ['Email', '#/comms']]) {
  await page.goto(url('#/home')); await page.waitForTimeout(1200);
  await page.locator('.lrail-item', { hasText: new RegExp(`^${label}`) }).first().hover(); await page.waitForTimeout(600);
  const peek = await btnText('.lrail-peek .rail-btn');
  if (label === 'Jobs') await page.screenshot({ path: `${base}/rail-peek-jobs.png` });
  await page.mouse.move(900, 500); await page.waitForTimeout(400);
  await page.goto(url(to)); await page.waitForTimeout(1800);
  const real = await btnText('.rail-slot .rail-btn');
  check(`${label}: the hover panel shows the same view buttons as the page list`, peek.length > 0 && peek === real, `${peek} vs ${real}`);
}
// the panel looks like the list it previews: same colour and width
await page.goto(url('#/home')); await page.waitForTimeout(1200);
await page.locator('.lrail-item', { hasText: /^Clients/ }).first().hover(); await page.waitForTimeout(600);
const peekLook = await page.evaluate(() => { const p = document.querySelector('.lrail-peek'); const c = getComputedStyle(p); return [c.backgroundColor, Math.round(p.getBoundingClientRect().width)]; });
check('Clients: the hover panel lists saved views, as the page list does', await page.locator('.lrail-peek .sx-section').count() === 1);
await page.locator('.lrail-item', { hasText: /^Clients/ }).first().click(); await page.waitForTimeout(1800);
const listLook = await page.evaluate(() => { const p = document.querySelector('.rail-slot'); const c = getComputedStyle(p); return [c.backgroundColor, Math.round(p.getBoundingClientRect().width)]; });
check('the hover panel is the same colour as the page list', peekLook[0] === listLook[0], `${peekLook[0]} vs ${listLook[0]}`);
check('and the same width', Math.abs(peekLook[1] - listLook[1]) <= 2, `${peekLook[1]} vs ${listLook[1]}`);
check('once on Clients, hovering Clients doesn\'t lay a second copy over its list', await page.locator('.lrail-peek').count() === 0);
await page.locator('.lrail-item', { hasText: /^Clients/ }).first().hover(); await page.waitForTimeout(600);
check('… even when the pointer comes back to it', await page.locator('.lrail-peek').count() === 0);
await page.screenshot({ path: `${base}/rail-clients.png` });
check('the Groups page says when there are no groups, instead of showing nothing', await page.locator('.groups-empty').count() === 1 && /See all clients/.test(await page.locator('.groups-empty').innerText()));
await page.goto(url('#/home')); await page.waitForTimeout(1200);
await page.locator('.lrail-item', { hasText: /^Jobs/ }).first().hover(); await page.waitForTimeout(600);
await page.locator('.lrail-peek .rail-btn', { hasText: 'Board' }).click(); await page.waitForTimeout(1500);
check('a view button in the hover panel opens that view', /#\/jobs\/board/.test(page.url()), page.url());
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
