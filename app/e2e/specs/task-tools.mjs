// Duplicate, move and merge on a task card; keyboard shortcuts; commands in the Ctrl+K bar.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 950 });
const tasks = () => page.evaluate(() => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Tasks').items.map((i) => i.fields));
const drawerText = () => page.locator('.drawer.tp-drawer').first().evaluate((e) => e.innerText + ' ' + [...e.querySelectorAll('input, textarea')].map((i) => i.value).join(' '));
const byTitle = async (t) => (await tasks()).filter((f) => f.Title === t);
await page.goto(url('#/plan/tasks')); await page.waitForTimeout(2500);
// two tasks for the same client
const empty = page.locator('.jb-empty');
await empty.locator('.tk-addrow').click();
{ const c = empty.locator('input[role=combobox]').first(); await c.click(); await c.fill('Brown'); await page.waitForTimeout(250); await empty.locator('.who-opt').first().click(); }
await empty.getByLabel('New task in the list', { exact: true }).fill('Payroll for December'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
const g = page.locator('.tk-group').first();
await g.locator('.tk-addrow').click(); await page.waitForTimeout(300);
await g.locator('input[aria-label^="New task in"]').first().fill('Payroll query'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement && document.activeElement.blur());
check('two tasks to work with', (await byTitle('Payroll for December')).length === 1 && (await byTitle('Payroll query')).length === 1);

// keyboard: ? lists the shortcuts, G then J goes to Jobs, G then T back
await page.keyboard.press('Shift+Slash'); await page.waitForTimeout(400);
check('? shows the shortcuts', await page.locator('.kb-dialog').count() === 1 && /G then/.test(await page.locator('.kb-dialog').innerText()));
await page.screenshot({ path: `${base}/task-tools-keys.png` });
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
check('Esc closes it', await page.locator('.kb-dialog').count() === 0);
await page.keyboard.press('g'); await page.keyboard.press('j'); await page.waitForTimeout(800);
check('G then J goes to Jobs', /#\/jobs/.test(page.url()), page.url());
await page.keyboard.press('g'); await page.keyboard.press('t'); await page.waitForTimeout(1200);
check('G then T goes to Tasks', /#\/plan\/tasks/.test(page.url()), page.url());
// typing in a box doesn't trigger shortcuts
await page.locator('input[type=search], input[placeholder*="Search"]').first().click(); await page.keyboard.type('gj'); await page.waitForTimeout(400);
check('typing in a box is left alone', /#\/plan\/tasks/.test(page.url()));
await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement && document.activeElement.blur());
// Ctrl+K commands
await page.keyboard.press('Control+k'); await page.waitForTimeout(400);
await page.keyboard.type('>'); await page.waitForTimeout(200);
check('> in the search box lists commands', await page.locator('.search-group', { hasText: 'Commands' }).count() === 1 && await page.locator('.search-hit').count() > 8);
await page.locator('.search-big input').fill('new task'); await page.waitForTimeout(200);
check('a command is found by its words', /New task/.test(await page.locator('.search-hit').first().innerText()));
await page.keyboard.press('Enter'); await page.waitForTimeout(800);
check('Enter runs it: a new task form opens', await page.locator('.drawer').count() === 1, await page.locator('.drawer h2, .drawer h1').first().innerText().catch(() => ''));
await page.keyboard.press('Escape'); await page.waitForTimeout(400);
if (await page.locator('.drawer').count()) { await page.locator('.drawer button[aria-label="Close"]').first().click().catch(() => {}); await page.waitForTimeout(300); }

// duplicate
await page.getByText('Payroll query', { exact: true }).first().click(); await page.waitForTimeout(900);
const tools = page.locator('.drawer.tp-drawer .ttools');
await tools.locator('button', { hasText: 'Duplicate' }).click();
await tools.locator('button', { hasText: 'Make a copy' }).click(); await page.waitForTimeout(1200);
const copy = (await byTitle('Payroll query (copy)'))[0];
check('Duplicate makes an open copy and opens it', !!copy && copy.Status === 'Open' && /Payroll query \(copy\)/.test(await drawerText()));
// move the copy to another client
await page.locator('.drawer.tp-drawer .ttools button', { hasText: 'Move…' }).click();
await page.locator('.drawer.tp-drawer select[aria-label="Move to"]').selectOption({ label: 'Acme Ltd' });
await page.locator('.drawer.tp-drawer .ttools button', { hasText: /^Move$/ }).click(); await page.waitForTimeout(900);
const moved = (await byTitle('Payroll query (copy)'))[0];
check('Move puts it with another client', moved.ClientKey && moved.ClientKey !== copy.ClientKey, `${copy.ClientKey} → ${moved.ClientKey}`);
await page.locator('.drawer.tp-drawer button[aria-label="Close"]').first().click().catch(() => page.keyboard.press('Escape')); await page.waitForTimeout(500);
// merge
await page.getByText('Payroll query', { exact: true }).first().click(); await page.waitForTimeout(900);
await page.locator('.drawer.tp-drawer .ttools button', { hasText: 'Merge into…' }).click();
await page.locator('.drawer.tp-drawer select[aria-label="Merge into"]').selectOption({ label: 'Payroll for December' }); await page.waitForTimeout(300);
check('merging says what will happen first', /cancelled with a note/.test(await page.locator('.drawer.tp-drawer .ttools-plan').innerText()));
await page.locator('.drawer.tp-drawer .ttools button', { hasText: /^Merge$/ }).click(); await page.waitForTimeout(1500);
const q = (await byTitle('Payroll query'))[0], keep = (await byTitle('Payroll for December'))[0];
check('the merged task is cancelled with a note', q.Status === 'Cancelled' && /Merged into/.test(q.BlockedReason));
check('the kept task has its description', /Merged from "Payroll query"/.test(keep.Description || ''));
check('and the kept task is opened', /Payroll for December/.test(await drawerText()));
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
