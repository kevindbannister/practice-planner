// Compliance laid out like Jobs: Board / List / Audit trail view buttons, the controls and health checks in the menu, one
// card per item with a due chip and one action, "Done today" moving a date on, the list grouped by area, and the registers
// (Our dates, Requests, Retention, AML) still there underneath.
import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1440, height: 940 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const mutate = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); (${fn})(s); localStorage.setItem('pp.demo', JSON.stringify(s)); })()`);

await page.goto(url('#/compliance')); await page.waitForTimeout(1500);
await mutate(`(s) => {
  const list = (n) => s.lists.find((x) => x.displayName === n);
  const add = (n, fields) => { const l = list(n); l.items.push({ id: String(l.nextItem++), fields }); };
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  add('PP Obligations', { Key: 'OB1', Title: 'Indemnity renewal', Kind: 'insurance', Due: d(-13), Repeat: 'yearly', Owner: 'Demo User', Status: 'active' });
  add('PP Obligations', { Key: 'OB2', Title: 'Supervision renewal', Kind: 'registration', Due: d(10), Repeat: 'yearly', Owner: 'Sam', Status: 'active' });
  add('PP Obligations', { Key: 'OB3', Title: 'Staff training', Kind: 'training', Due: '', Repeat: 'yearly', Status: 'active' });
  add('PP Compliance Log', { Key: 'CLX1', Kind: 'breach', ClientKey: 'C1', Opened: d(-1), Due: d(2), Status: 'open', Owner: 'Demo User', Summary: 'Payroll summary sent to the wrong director', Reported: '', Created: new Date().toISOString(), CreatedBy: 'Demo User' });
  add('PP Compliance Log', { Key: 'CLX2', Kind: 'sar', Person: 'Alex Morgan', Opened: d(-5), Due: d(25), Status: 'open', Owner: 'Sam', Summary: 'Wants copies of payroll records', Created: new Date().toISOString(), CreatedBy: 'Sam' });
}`);
await page.reload(); await page.waitForTimeout(3000);

const btns = (await page.locator('.rail-btns .rail-btn').allInnerTexts()).map((x) => x.trim()).join('|');
check('menu: Board, List and Audit trail buttons', btns === 'Board|List|Audit trail', btns);
check('Board is the lit button', (await page.locator('.rail-btns .rail-btn[aria-current=page]').innerText()).trim() === 'Board');
check('registers listed under them', await page.locator('.rail-group').filter({ hasText: 'Registers' }).count() === 1);
check('page head says Compliance', (await page.locator('.cp-page .jb-head h1').innerText()) === 'Compliance');
const stats = (await page.locator('.jb-stats').innerText()).replace(/\s+/g, ' ');
check('head stats', /act now/.test(stats) && /1 ICO decision/.test(stats) && /AML gaps/.test(stats) && /records to review/.test(stats), stats);
check('controls and health checks in the secondary menu', await page.locator('.rail-slot .jb-menu .jb-quick').count() === 1 && await page.locator('.rail-slot .jb-menu .cp-hl').count() === 3);
const cols = (await page.locator('.cp-board > .cp-col .jb-col-h h3').allInnerTexts()).join('|');
check('columns Act now, This month, Later', cols === 'Act now|This month|Later', cols);
const now = page.locator('.cp-col[aria-label="Act now"]');
check('the breach comes first in Act now, with its ICO chip', /Payroll summary sent/.test(await now.locator('.cp-card').first().innerText()) && /ICO decision · 2 days left/.test(await now.locator('.cp-card').first().innerText()));
const pi = page.locator('.cp-card', { hasText: 'Indemnity renewal' });
check('overdue date: in Act now, red chip, owner, Done today', await now.locator('.cp-card', { hasText: 'Indemnity renewal' }).count() === 1 && /13 days late/.test(await pi.innerText()) && await pi.locator('.jb-dl.overdue').count() === 1 && await pi.locator('.jb-av').count() === 1 && await pi.getByRole('button', { name: 'Done today' }).count() === 1);
check('date due in 10 days is in This month', await page.locator('.cp-col[aria-label="This month"] .cp-card', { hasText: 'Supervision renewal' }).count() === 1);
check('undated date in Later, asking for a date', /Set a date/.test(await page.locator('.cp-col[aria-label="Later"] .cp-card', { hasText: 'Staff training' }).innerText()));
await page.screenshot({ path: `${base}/compliance/board.png` });

await pi.getByRole('button', { name: 'Done today' }).click(); await page.waitForTimeout(1200);
const piAfter = page.locator('.cp-card', { hasText: 'Indemnity renewal' });
check('Done today moves the date on a year, into Later', await page.locator('.cp-col[aria-label="Later"] .cp-card', { hasText: 'Indemnity renewal' }).count() === 1 && !/late/.test(await piAfter.innerText()), (await piAfter.innerText()).replace(/\s+/g, ' '));

// quick filters and filters
const menu = page.locator('.rail-slot .jb-menu');
await menu.getByRole('button', { name: /^Breaches,/ }).click(); await page.waitForTimeout(300);
check('ICO decision shows only the breach', await page.locator('.cp-card').count() === 1 && /Showing:\s*Breaches/.test(await page.locator('.jb-active').innerText()));
await page.locator('.jb-active .jb-ac button').click(); await page.waitForTimeout(300);
await menu.getByRole('combobox', { name: 'Area' }).selectOption('dates'); await page.waitForTimeout(300);
check('area filter: our dates only', await page.locator('.cp-card').count() === 3, String(await page.locator('.cp-card').count()));
await menu.getByRole('button', { name: 'Clear' }).click(); await page.waitForTimeout(300);
await menu.getByRole('button', { name: 'Arrange' }).click();
await menu.getByRole('switch', { name: /Show done/ }).check(); await page.waitForTimeout(300);
check('Show done adds a Done column', await page.locator('.cp-col[aria-label="Done"]').count() === 1);
await menu.getByRole('switch', { name: /Show done/ }).uncheck();
await menu.getByRole('button', { name: 'Close arrange' }).click();

// a card opens its register
await page.locator('.cp-card', { hasText: 'Alex Morgan' }).locator('.cp-t').click(); await page.waitForTimeout(1000);
check('a request card opens Requests and incidents', /#\/compliance\/requests/.test(page.url()) && /Requests and incidents/.test(await page.locator('.cp-h').innerText()));
check('the register still lists it', await page.getByText('Wants copies of payroll records').count() > 0);

// list view
await page.locator('.rail-btns .rail-btn', { hasText: 'List' }).click(); await page.waitForTimeout(1200);
const groups = (await page.locator('.cp-page .jb-lgroup .jb-gh h3').allInnerTexts()).join('|');
check('list grouped by area', /^Our dates\|Requests and incidents/.test(groups), groups);
check('list rows have chips and actions', await page.locator('.jb-t tbody tr', { hasText: 'Supervision renewal' }).getByRole('button', { name: 'Done today' }).count() === 1);
await page.screenshot({ path: `${base}/compliance/list.png` });

// the other pages
await page.goto(url('#/compliance/obligations')); await page.waitForTimeout(1200);
check('Our dates register still works', await page.getByRole('button', { name: 'Add the usual list' }).count() === 1 && await page.locator('.cp-back').count() === 1);
await page.goto(url('#/compliance/audit')); await page.waitForTimeout(1200);
check('Audit trail lit and shown', (await page.locator('.rail-btns .rail-btn[aria-current=page]').innerText()).trim() === 'Audit trail' && await page.getByRole('button', { name: 'Download CSV' }).count() === 1);
await page.goto(url('#/compliance/overview')); await page.waitForTimeout(1200);
check('old overview address shows the board', await page.locator('.cp-board').count() === 1);

// phone
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('#/compliance')); await page.waitForTimeout(2000);
check('phone: controls fold away', await page.locator('details.jb-fold').count() === 1);
check('phone: no sideways page scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: `${base}/compliance/phone.png` });

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
