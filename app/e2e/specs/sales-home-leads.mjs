// Sales: the menu's view buttons, the Sales home (totals, the funnel, Do next, pipeline by stage, recently decided, the
// menu's month and sources) and Leads laid out like Jobs (cards and list, quick filters, filters, + Deal and quick add).
import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1440, height: 940 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const mutate = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); (${fn})(s); localStorage.setItem('pp.demo', JSON.stringify(s)); })()`);
const demo = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); return (${fn})(s); })()`);

await page.goto(url('#/sales')); await page.waitForTimeout(1500);
await mutate(`(s) => {
  const list = (n) => s.lists.find((x) => x.displayName === n);
  const add = (n, fields) => { const l = list(n); l.items.push({ id: String(l.nextItem++), fields }); };
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  add('PP Leads', { Key: 'L1', Title: 'Bright Bakes', Kind: 'business', Status: 'open', Owner: 'Demo User', Source: 'Referral', Email: 'hello@brightbakes.example', Received: d(-4), Created: d(-4) });
  add('PP Leads', { Key: 'L2', Title: 'Orchard Physio', Kind: 'business', Status: 'open', Owner: 'Sam', Source: 'Website', Received: d(-6), Created: d(-6) });
  add('PP Leads', { Key: 'L3', Title: 'Hill and Co', Kind: 'individual', Status: 'open', Owner: 'Demo User', Source: 'Referral', Received: d(-1), Created: d(-1) });
  add('PP Leads', { Key: 'L4', Title: 'Acme Trading', Kind: 'business', Status: 'converted', ClientKey: 'C1', Owner: 'Sam', Source: 'Referral', Received: d(-40), Created: d(-40), Updated: d(-10) });
  add('PP Opportunities', { Key: 'O1', Title: 'Annual accounts', LeadKey: 'L1', Stage: 'contacted', Value: 1800, Owner: 'Demo User', FollowUp: d(-3), NextAction: 'Call about bank access', LastContact: d(-4), Created: d(-4), Order: 1 });
  add('PP Opportunities', { Key: 'O2', Title: 'Payroll', LeadKey: 'L2', Stage: 'new', Value: 900, Owner: 'Sam', FollowUp: d(2), Created: d(-6), Order: 2 });
  add('PP Opportunities', { Key: 'O5', Title: 'VAT registration', ClientKey: 'C1', LeadKey: 'L4', Stage: 'accepted', Outcome: 'won', Value: 600, Owner: 'Sam', Created: d(-40), StageSince: d(-22), Updated: d(-22) });
  add('PP Opportunities', { Key: 'O6', Title: 'Self assessment', LeadKey: 'L2', Stage: 'sent', Outcome: 'lost', LostReason: 'Price', Value: 400, Created: d(-30), Updated: d(-5) });
}`);
await page.reload(); await page.waitForTimeout(3000);

// the menu
const btns = await page.locator('.rail-btns .rail-btn').allInnerTexts();
check('six view buttons in the menu', btns.map((x) => x.trim()).join('|') === 'Home|Pipeline|Leads|Proposals|Billing|Reports', btns.join('|'));
check('Home is lit', (await page.locator('.rail-btn[aria-current="page"]').innerText()).trim() === 'Home');
check('letters and onboarding still in the menu', await page.locator('.rail-link', { hasText: 'Letters and onboarding' }).count() === 1);

// the home page
check('head says Sales', await page.locator('.sh-page .jb-head h1').innerText() === 'Sales');
const stats = (await page.locator('.jb-stats').innerText()).replace(/\s+/g, ' ');
check('totals: 2 open, £2,700, 1 late, 50% win rate, 18 days', /2 open deals/.test(stats) && /£2,700/.test(stats) && /1 follow-ups late/.test(stats) && /50%/.test(stats) && /18 days/.test(stats), stats);
const fun = (await page.locator('.sh-funnel').innerText()).replace(/\s+/g, ' ');
check('funnel: 3 leads, 2 not contacted, 2 deals', /Leads 3 2 not contacted/.test(fun) && /Open deals 2 £2,700/.test(fun), fun);
const todo = page.locator('.sh-do .sh-row');
const tt = (await page.locator('.sh-do').innerText()).replace(/\s+/g, ' ');
check('Do next: the late follow-up, the uncontacted lead and the upcoming follow-up', /Call about bank access/.test(tt) && /3 days late/.test(tt) && /First contact: Orchard Physio/.test(tt) && /Follow up Orchard Physio/.test(tt), tt);
check('Do next rows have an action', await todo.first().locator('a.btn').count() === 1);
check('pipeline by stage bars', await page.locator('[aria-label="Pipeline by stage"] .sh-bars li').count() === 2);
const dec = (await page.locator('[aria-label="Recently decided"]').innerText()).replace(/\s+/g, ' ');
check('recently decided', /Lost · price/.test(dec) && /Won £600/.test(dec), dec);
const menu = page.locator('.rail-slot .jb-menu');
const mt = (await menu.innerText()).replace(/\s+/g, ' ');
check('menu: this month and where leads come from', /This month/.test(mt) && /Where leads come from/.test(mt) && /Referral 3/.test(mt), mt);
await page.screenshot({ path: `${base}/sales/home.png` });
await menu.getByRole('combobox', { name: 'Show work for' }).selectOption('me'); await page.waitForTimeout(300);
check('Show work for: Me', /1 open deal\b/.test((await page.locator('.jb-stats').innerText()).replace(/\s+/g, ' ')));
await menu.getByRole('combobox', { name: 'Show work for' }).selectOption('all'); await page.waitForTimeout(200);

// leads
await page.locator('.rail-btn', { hasText: 'Leads' }).click(); await page.waitForTimeout(1200);
check('Leads page from the menu', page.url().includes('#/sales/leads') && await page.locator('.ld-page .jb-head h1').innerText() === 'Leads');
const ls = (await page.locator('.jb-stats').innerText()).replace(/\s+/g, ' ');
check('lead totals: 3 open, 2 not contacted, £2,700, 1 became a client', /3 open leads/.test(ls) && /2 not contacted/.test(ls) && /£2,700/.test(ls) && /1 became clients/.test(ls), ls);
check('three open lead cards', await page.locator('.ld-card').count() === 3);
const bb = page.locator('.ld-card', { hasText: 'Bright Bakes' });
const bt = (await bb.innerText()).replace(/\s+/g, ' ');
check('card: type, source, follow-up late, deal and value, next step, buttons', /Business · Referral/.test(bt) && /Follow-up late/.test(bt) && /1 deal · £1,800/.test(bt) && /Call about bank access/.test(bt) && /Log call/.test(bt) && await bb.locator('a[href^="mailto:"]').count() === 1, bt);
const op = (await page.locator('.ld-card', { hasText: 'Orchard Physio' }).innerText()).replace(/\s+/g, ' ');
check('not contacted chip', /Not contacted 6 days/.test(op), op);
check('no deal yet chip', /No deal yet/.test(await page.locator('.ld-card', { hasText: 'Hill and Co' }).innerText()));
const lm = page.locator('.rail-slot .jb-menu');
const qf = (await lm.locator('.jb-qf').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).join('|');
check('quick filter counts', qf === 'Not contacted 2|No deal yet 1|Mine 2|Follow-up late 1', qf);
await lm.getByRole('button', { name: /^Mine,/ }).click(); await page.waitForTimeout(300);
check('Mine shows my two', await page.locator('.ld-card').count() === 2);
await lm.getByRole('button', { name: /^Mine,/ }).click();
await lm.getByRole('combobox', { name: 'Status' }).selectOption('converted'); await page.waitForTimeout(300);
const conv = (await page.locator('.ld-card').allInnerTexts()).join(' ');
check('status: became clients', await page.locator('.ld-card').count() === 1 && /Won · now a client/.test(conv), conv.replace(/\s+/g, ' '));
await lm.getByRole('button', { name: 'Clear' }).click(); await page.waitForTimeout(300);
await lm.getByRole('combobox', { name: 'Source' }).selectOption('Website'); await page.waitForTimeout(300);
check('source filter', await page.locator('.ld-card').count() === 1);
await lm.getByRole('button', { name: 'Clear' }).click(); await page.waitForTimeout(300);
await page.screenshot({ path: `${base}/sales/leads.png` });

// + Deal on a card
const hill = page.locator('.ld-card', { hasText: 'Hill and Co' });
await hill.getByRole('button', { name: 'Deal' }).click();
await hill.getByRole('textbox').fill('Self assessment 2026'); await hill.getByRole('button', { name: 'Add' }).click(); await page.waitForTimeout(1500);
const made = await demo(`(s) => s.lists.find((x) => x.displayName === 'PP Opportunities').items.filter((i) => i.fields.LeadKey === 'L3').map((i) => i.fields.Title)`);
check('+ Deal starts a deal for the lead', made.length === 1 && made[0] === 'Self assessment 2026', JSON.stringify(made));
check('and the card shows it', /1 deal/.test(await hill.innerText()));
const logged = await demo(`(s) => s.lists.find((x) => x.displayName === 'PP Sales Audit Trail').items.some((i) => i.fields.Action === 'created' && i.fields.EntityType === 'opportunity')`);
check('with an audit line', logged);

// list view
await lm.getByRole('button', { name: 'List' }).click(); await page.waitForTimeout(400);
check('list view', await page.locator('.jb-list tbody tr').count() === 3);
await lm.getByRole('button', { name: 'Cards' }).click();

// quick add with the duplicate check
const qa = page.locator('form.ld-quick');
await qa.getByRole('textbox', { name: 'Name' }).fill('Bright Bakes');
await qa.getByRole('button', { name: 'Add' }).click(); await page.waitForTimeout(600);
check('quick add warns of a duplicate', /may already be in Xproflow/.test(await qa.innerText()));
await qa.getByRole('textbox', { name: 'Name' }).fill('Fresh Fields Ltd');
await qa.getByRole('combobox', { name: 'Source' }).selectOption('Website');
await qa.getByRole('textbox', { name: "What they're asking for" }).fill('Monthly bookkeeping');
await qa.getByRole('button', { name: 'Add' }).click(); await page.waitForTimeout(1800);
check('quick add saves the lead and its deal', /Fresh Fields Ltd added with a deal/.test(await qa.innerText()) && await page.locator('.ld-card', { hasText: 'Fresh Fields Ltd' }).count() === 1);

// reports
await page.locator('.rail-btn', { hasText: 'Reports' }).click(); await page.waitForTimeout(1200);
check('Reports is its own page', page.url().includes('#/sales/reports') && (await page.locator('.rail-btn[aria-current="page"]').innerText()).trim() === 'Reports');

// phone
await page.setViewportSize({ width: 390, height: 844 });
for (const h of ['#/sales', '#/sales/leads']) {
  await page.goto(url(h)); await page.waitForTimeout(1800);
  check(`phone ${h}: controls fold away, no sideways scroll`, await page.locator('details.jb-fold').count() === 1 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}
await page.screenshot({ path: `${base}/sales/leads-phone.png` });

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
