// Plan > Inbox: everything that needs you, sorted with the keyboard; Plan my day; To Do and Planner only when turned on (read only).
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 950 });
const tasks = () => page.evaluate(() => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Tasks').items.map((i) => i.fields));
const today = new Date().toISOString().slice(0, 10);
await page.goto(url('#/plan/inbox')); await page.waitForTimeout(3000);
const ci = page.locator('.ci');
check('the combined inbox is on Plan > Inbox, above the tasks to file', await ci.count() === 1 && await page.locator('.ci-file-h').count() === 1);
check('Plan my day is at the top', /Plan my day/.test(await page.locator('.ci-day').innerText()));
const n0 = await ci.locator('.ci-item').count();
const srcs = await ci.locator('.ci-src').allInnerTexts();
check('it lists notices and flagged emails', n0 > 0 && srcs.some((x) => /for you/i.test(x)), srcs.slice(0, 6).join(','));
check('To Do and Planner are off until you turn them on', !srcs.some((x) => /to do|planner/i.test(x)));
await ci.locator('button', { hasText: 'Sources' }).click();
await ci.locator('.ci-sources label', { hasText: 'Microsoft To Do' }).locator('input').check(); await page.waitForTimeout(400);
await ci.locator('.ci-sources label', { hasText: 'Microsoft Planner' }).locator('input').check(); await page.waitForTimeout(1500);
const srcs2 = await ci.locator('.ci-src').allInnerTexts();
check('turned on, To Do and Planner tasks appear (open ones only)', srcs2.filter((x) => /to do/i.test(x)).length === 3 && srcs2.filter((x) => /planner/i.test(x)).length === 1, srcs2.join(','));
check('it says they are only read', /only read/.test(await ci.locator('.ci-sources').innerText()));
await page.screenshot({ path: `${base}/combined-inbox.png` });
// keyboard: move to the To Do item about insurance and make a task planned for today with P
await page.evaluate(() => document.activeElement && document.activeElement.blur());
const titles = await ci.locator('.ci-title').allInnerTexts();
const idx = titles.findIndex((t) => /PI insurance/.test(t));
await page.keyboard.press('Home');
for (let i = 0; i < idx; i++) await page.keyboard.press('j');
await page.waitForTimeout(200);
check('J moves the selection', /PI insurance/.test(await ci.locator('.ci-item.on').innerText()));
await page.keyboard.press('p'); await page.waitForTimeout(1500);
const made = (await tasks()).find((t) => /PI insurance/.test(t.Title));
check('P makes a task from it, planned for today', made && made.PlannedDate === today && /From Microsoft To Do/.test(made.Description || ''), JSON.stringify(made && { p: made.PlannedDate }));
check('it leaves the inbox and appears in Plan my day', !(await ci.locator('.ci-title').allInnerTexts()).some((t) => /PI insurance/.test(t)) && /PI insurance/.test(await page.locator('.ci-day').innerText()));
// S snoozes the selected one; D clears the next
const before = await ci.locator('.ci-item').count();
const first = (await ci.locator('.ci-item.on .ci-title').innerText()).trim();
await page.keyboard.press('s'); await page.waitForTimeout(1200);
check('S snoozes it until tomorrow', await ci.locator('.ci-item').count() === before - 1 && !(await ci.locator('.ci-title').allInnerTexts()).includes(first), first);
const second = (await ci.locator('.ci-item.on .ci-title').innerText()).trim();
await page.keyboard.press('d'); await page.waitForTimeout(1200);
check('D completes or clears it', !(await ci.locator('.ci-title').allInnerTexts()).includes(second), second);
// G then I gets here from anywhere
await page.goto(url('#/jobs')); await page.waitForTimeout(1500);
await page.keyboard.press('g'); await page.keyboard.press('i'); await page.waitForTimeout(1200);
check('G then I opens the inbox', /#\/plan\/inbox/.test(page.url()));
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
