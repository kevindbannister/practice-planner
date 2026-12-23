// The new look, tried a section at a time: the "New look" switch in a section's menu gives that section's pages the job-card
// look (every box on the job card's frame, the big-number tiles as figure boxes with chips), is remembered, and stays in its section.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 1000 });
const OUT = process.env.E2E_OUT || '/tmp';
const on = () => page.evaluate(() => document.documentElement.hasAttribute('data-look3'));
const sw = () => page.locator('.look3-sw').first();

await page.goto(url('#/plan')); await page.waitForTimeout(2200);
check('each section has a New look switch', await sw().count() === 1 && await sw().getAttribute('aria-pressed') === 'false');
check('the look is off to start with', !(await on()));
const radius = () => page.locator('.jb-stat').first().evaluate((e) => getComputedStyle(e).borderRadius);
const before = await radius();
await sw().click(); await page.waitForTimeout(400);
check('switching it on gives the page the look', await on() && await sw().getAttribute('aria-pressed') === 'true');
check('the tiles become job-card boxes', (await radius()) === '12px', `${before} → ${await radius()}`);
await page.screenshot({ path: `${OUT}/new-look-plan.png` });
await page.goto(url('#/plan/month')); await page.waitForTimeout(1200);
check('it stays on across the section', await on());
await page.goto(url('#/comms')); await page.waitForTimeout(1500);
check('another section keeps its own look', !(await on()) && await sw().getAttribute('aria-pressed') === 'false');
await page.goto(url('#/plan')); await page.reload(); await page.waitForTimeout(2200);
check('it is remembered', await on());
await sw().click(); await page.waitForTimeout(400);
check('switching it off goes back', !(await on()) && (await radius()) === before);

// Jobs: with the switch on, the List is the Jobs test view
await page.goto(url('#/jobs')); await page.waitForTimeout(2000);
await sw().click(); await page.waitForTimeout(600);
check('Jobs with the look on shows the new List', await page.locator('.jb-page.jb-look3 .jb-hn').count() === 1 && await page.locator('a.jb-try:visible').count() === 0);
await page.goto(url('#/jobs/board')); await page.waitForTimeout(1500);
check('and its Board takes the look too', await on() && await page.locator('.jb-col').count() >= 1);
await sw().click(); await page.waitForTimeout(400);

// every other section can take it
for (const [n, h] of [['tasks', '#/plan/tasks'], ['clients', '#/clients/all'], ['sales', '#/sales'], ['files', '#/files'], ['compliance', '#/compliance'], ['reports', '#/practice']]) {
  await page.goto(url(h)); await page.waitForTimeout(1500);
  await sw().click(); await page.waitForTimeout(400);
  check(`${n}: the switch gives the look`, await on());
  await page.screenshot({ path: `${OUT}/new-look-${n}.png` });
  await sw().click(); await page.waitForTimeout(200);
}
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
