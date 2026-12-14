// The pipeline laid out like Jobs (board and list, menu controls, quick filters, drag to move), and a client's Work
// page as a List or Board of Jobs-style cards with the client's tasks underneath.
import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1440, height: 940 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const mutate = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); (${fn})(s); localStorage.setItem('pp.demo', JSON.stringify(s)); })()`);
const demo = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); return (${fn})(s); })()`);

await page.goto(url('#/sales/pipeline')); await page.waitForTimeout(1500);
// a few leads and deals across the stages
await mutate(`(s) => {
  const list = (n) => s.lists.find((x) => x.displayName === n);
  const add = (n, fields) => { const l = list(n); l.items.push({ id: String(l.nextItem++), fields }); };
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  add('PP Leads', { Key: 'L1', Title: 'Bright Bakes', Kind: 'business', Status: 'open', Owner: 'Demo User' });
  add('PP Leads', { Key: 'L2', Title: 'Orchard Physio', Kind: 'business', Status: 'open', Owner: 'Sam' });
  add('PP Opportunities', { Key: 'O1', Title: 'Annual accounts', LeadKey: 'L1', Stage: 'new', Value: 1800, Owner: 'Demo User', FollowUp: d(-3), NextAction: 'Call about bank access', Order: 1 });
  add('PP Opportunities', { Key: 'O2', Title: 'Payroll', LeadKey: 'L2', Stage: 'new', Value: 900, Owner: 'Sam', FollowUp: d(2), Order: 2 });
  add('PP Opportunities', { Key: 'O3', Title: 'Bookkeeping', ClientKey: 'C1', Stage: 'qualified', Value: 2400, Owner: 'Demo User', FollowUp: d(20), StageSince: d(-6) });
  add('PP Opportunities', { Key: 'O4', Title: 'Tax planning', LeadKey: 'L1', Stage: 'sent', Value: 1200, Owner: 'Sam' });
  add('PP Opportunities', { Key: 'O5', Title: 'VAT registration', ClientKey: 'C1', Stage: 'accepted', Outcome: 'won', Value: 600, Owner: 'Demo User' });
  add('PP Opportunities', { Key: 'O6', Title: 'Self assessment', LeadKey: 'L2', Stage: 'sent', Outcome: 'lost', LostReason: 'Price', Value: 400 });
}`);
await page.reload(); await page.waitForTimeout(3000);

check('page head says Pipeline', await page.locator('.dl-page .jb-head h1').innerText() === 'Pipeline');
const stats = await page.locator('.jb-stats').innerText();
check('totals: 4 open, £6,300, 1 late, 1 this week, 1 won', /4\s*open deals/.test(stats) && /£6,300/.test(stats) && /1\s*follow-ups late/.test(stats) && /1\s*follow up this week/.test(stats) && /1\s*won/.test(stats), stats.replace(/\s+/g, ' '));
check('controls in the secondary menu', await page.locator('.rail-slot .jb-menu .jb-quick').count() === 1);
const cols = await page.locator('.dl-board > .dl-col .jb-col-h h3').allInnerTexts();
check('a column per stage', cols.length === 8 && cols[0] === 'New lead' && cols[7] === 'Accepted', cols.join('|'));
const newCol = page.locator('.dl-col[aria-label="New lead"]');
check('New lead column: 2 cards and their value', await newCol.locator('.dl-card').count() === 2 && /£2,700/.test(await newCol.locator('.jb-col-h').innerText()));
const card = newCol.locator('.dl-card').first();
const ct = await card.innerText();
check('card: who, deal, follow-up, stage, next action, value, owner', /Bright Bakes/.test(ct) && /Annual accounts/.test(ct) && /3 days late/.test(ct) && /New lead/.test(ct) && /Call about bank access/.test(ct) && /£1,800/.test(ct) && await card.locator('.jb-av').count() === 1, ct.replace(/\s+/g, ' '));
check('late follow-up chip is red', await card.locator('.jb-dl.overdue').count() === 1);
check('won deal in Accepted, lost hidden', await page.locator('.dl-col[aria-label="Accepted"] .dl-card').count() === 1 && await page.getByText('Self assessment').count() === 0);
await page.screenshot({ path: `${base}/deals/board.png` });

// quick filters
const menu = page.locator('.rail-slot .jb-menu');
const qf = await menu.locator('.jb-qf').allInnerTexts();
const qft = qf.map((x) => x.replace(/\s+/g, ' ').trim()).join('|');
check('quick filter counts', qft === 'Mine 3|Late 1|This week 2|No date 1', qft);
await menu.getByRole('button', { name: /^Late,/ }).click(); await page.waitForTimeout(300);
const lateN = await page.locator('.dl-card').count(); const act = await page.locator('.jb-active').innerText();
check('Late shows only the late deal, with a chip', lateN === 1 && /Showing:\s*Late/.test(act), `${lateN} / ${act}`);
await page.locator('.jb-active .jb-ac button').click(); await page.waitForTimeout(300);
await menu.getByRole('combobox', { name: 'Owner' }).selectOption('Sam'); await page.waitForTimeout(300);
check('owner filter', await page.locator('.dl-card').count() === 2);
await menu.getByRole('button', { name: 'Clear' }).click(); await page.waitForTimeout(300);

// arrange: lost and deferred
await menu.getByRole('button', { name: 'Arrange' }).click();
await menu.getByRole('switch', { name: 'Show lost and deferred' }).check(); await page.waitForTimeout(300);
check('Lost column when asked', await page.locator('.dl-col[aria-label="Lost"] .dl-card').count() === 1 && /Lost · Price/.test(await page.locator('.dl-col[aria-label="Lost"]').innerText()));
await menu.getByRole('switch', { name: 'Show lost and deferred' }).uncheck();
await menu.getByRole('button', { name: 'Close arrange' }).click();

// drag a card to Contacted
const from = await card.boundingBox();
const to = await page.locator('.dl-col[aria-label="Contacted"]').boundingBox();
await page.mouse.move(from.x + 40, from.y + 20); await page.mouse.down();
await page.mouse.move(from.x + 60, from.y + 30, { steps: 4 });
await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 12 }); await page.waitForTimeout(200);
await page.mouse.up(); await page.waitForTimeout(1500);
const st = await demo(`(s) => s.lists.find((x) => x.displayName === 'PP Opportunities').items.find((i) => i.fields.Key === 'O1').fields.Stage`);
check('dragging a card moves the deal', st === 'contacted', st);
check('and it shows in Contacted', await page.locator('.dl-col[aria-label="Contacted"] .dl-card', { hasText: 'Annual accounts' }).count() === 1);

// list view
await menu.getByRole('button', { name: 'List' }).click(); await page.waitForTimeout(500);
const heads = await page.locator('.jb-list .jb-gh h3').allInnerTexts();
check('list: a table per stage with deals', heads.join('|') === 'New lead|Contacted|Qualified|Proposal sent|Accepted', heads.join('|'));
check('list rows link to the deal', await page.locator('.jb-list a.jb-cn[href="#/sales/opp/O3"]').count() === 1);
await page.screenshot({ path: `${base}/deals/list.png` });
await page.locator('.jb-list a.jb-cn[href="#/sales/opp/O3"]').click(); await page.waitForTimeout(1200);
check('opening a deal', page.url().includes('#/sales/opp/O3'));
await page.goto(url('#/sales/pipeline')); await page.waitForTimeout(1500);
await page.locator('.rail-slot .jb-menu').getByRole('button', { name: 'Board' }).click(); await page.waitForTimeout(300);

// client Work page: List and Board, Jobs-style
await page.goto(url('#/clients/C1/work')); await page.waitForTimeout(3000);
const views = page.getByRole('group', { name: 'View as' });
check('client work: two views, List and Board', (await views.getByRole('button').allInnerTexts()).map((x) => x.trim()).join('|') === 'List|Board');
check('no Overview / Tasks / Job stages tabs', await page.getByRole('button', { name: 'Job stages' }).count() === 0 && await page.getByRole('button', { name: 'Overview', exact: true }).count() === 0);
await views.getByRole('button', { name: 'List' }).click(); await page.waitForTimeout(500);
check('list: the Jobs table', await page.locator('.wk-sec .jb-list .jb-t').count() > 0 && /^job$/i.test(await page.locator('.wk-sec .jb-t thead th').first().innerText()));
check('list rows lead with the job, not the client name', !(await page.locator('.wk-sec .jb-t tbody th').allInnerTexts()).some((x) => /Acme Ltd/.test(x)));
await page.screenshot({ path: `${base}/deals/client-list.png` });
await views.getByRole('button', { name: 'Board' }).click(); await page.waitForTimeout(500);
check('board: Jobs cards in status columns', await page.locator('.wk-sec .jb-board .jb-col').count() >= 1 && await page.locator('.wk-sec .jb-board .jb-card').count() > 0);
check('board card has the stage button', await page.locator('.wk-sec .jb-card .jb-st').count() > 0);
await page.locator('.wk-sec .jb-card .jb-cn').first().click(); await page.waitForTimeout(800);
check('a card opens the job', await page.locator('[role=dialog], .drawer, .editor').count() > 0);
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
check('tasks below, with quick add', await page.locator('#wk-tasks-h').count() === 1 && await page.locator('.wk-sec').nth(1).locator('input').count() > 0);
check('remembers the board', await page.evaluate(() => localStorage.getItem('pp.clientwork.layout')) === 'board');
await page.screenshot({ path: `${base}/deals/client-board.png` });
await views.getByRole('button', { name: 'List' }).click();

// phone
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('#/sales/pipeline')); await page.waitForTimeout(2000);
check('phone: controls fold away', await page.locator('details.jb-fold').count() === 1);
check('phone: no sideways page scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: `${base}/deals/phone.png` });

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
