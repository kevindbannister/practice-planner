// People and watchers on a task: add a person and a watcher, watch it yourself, and the change history is written so watchers hear of it.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 950 });
const list = (name) => page.evaluate((n) => window.__fakeGraph.state.lists.find((x) => x.displayName === n).items.map((i) => i.fields), name);
const taskRow = async (title) => (await list('PP Tasks')).find((f) => f.Title === title);
await page.goto(url('#/plan/tasks')); await page.waitForTimeout(2500);
const T = 'Send the engagement letter';
const empty = page.locator('.jb-empty');
await empty.locator('.tk-addrow').click();
{ const c = empty.locator('input[role=combobox]').first(); await c.click(); await c.fill('Brown'); await page.waitForTimeout(250); await empty.locator('.who-opt').first().click(); }
await empty.getByLabel('New task in the list', { exact: true }).fill(T); await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
await page.keyboard.press('Escape');
await page.getByText(T, { exact: true }).first().click(); await page.waitForTimeout(1000);
const box = page.locator('.drawer.tp-drawer .tpp');
check('the task card shows its people and watchers', await box.count() === 1 && /People/i.test(await box.innerText()) && /Watchers/i.test(await box.innerText()));
const before = await taskRow(T);
await box.locator('select[aria-label="Add a person"]').selectOption('Alex'); await page.waitForTimeout(700);
check('a person can be added', /Alex/.test(await box.locator('.tpp-row').first().innerText()) && (await taskRow(T)).People === 'Alex', (await taskRow(T)).People);
await box.locator('button', { hasText: /^Watch$/ }).click(); await page.waitForTimeout(700);
const me = (await taskRow(T)).Watchers;
check('you can watch it', !!me && await box.locator('button', { hasText: 'Stop watching' }).count() === 1, me);
await box.locator('select[aria-label="Add a watcher"]').selectOption({ index: 1 }); await page.waitForTimeout(700);
check('a colleague can be added as a watcher', (await taskRow(T)).Watchers.split(';').length === 2);
await box.locator('button', { hasText: 'Stop watching' }).click(); await page.waitForTimeout(700);
check('stop watching takes you off', (await taskRow(T)).Watchers.split(';').length === 1);
await box.locator('.tpp-chip button[aria-label="Take Alex off this task"]').click(); await page.waitForTimeout(700);
check('a person can be taken off', !(await taskRow(T)).People);
check('the version goes up with each change', Number((await taskRow(T)).Version || 0) >= Number(before.Version || 0) + 5);
await page.screenshot({ path: `${base}/task-people.png` });
// a status change from the card is written to the history
const n0 = (await list('PP Task History')).length;
await page.locator('.drawer.tp-drawer button', { hasText: 'Mark done…' }).click(); await page.waitForTimeout(300);
await page.locator('.drawer.tp-drawer .complete-box button', { hasText: 'Finish' }).click(); await page.waitForTimeout(900);
const ev = (await list('PP Task History')).slice(n0);
check('finishing it from the card writes the history', ev.some((e) => e.EventType === 'status' && e.After === 'Done'), JSON.stringify(ev.map((e) => e.EventType)));
// My tasks includes a task you are one of the people on
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
