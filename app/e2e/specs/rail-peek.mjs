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
await page.goto(url('#/home')); await page.waitForTimeout(1200);
await page.locator('.lrail-item', { hasText: /^Jobs/ }).first().hover(); await page.waitForTimeout(600);
await page.locator('.lrail-peek .rail-btn', { hasText: 'Board' }).click(); await page.waitForTimeout(1500);
check('a view button in the hover panel opens that view', /#\/jobs\/board/.test(page.url()), page.url());
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
