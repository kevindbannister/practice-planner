// From proposal to client laid out like Jobs: a column per step with who it's waiting on, cards with the next action,
// quick filters, the list view, the menu's "Also here" links, and the old table of every proposal.
import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1440, height: 940 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const mutate = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); (${fn})(s); localStorage.setItem('pp.demo', JSON.stringify(s)); })()`);

await page.goto(url('#/sales/proposals')); await page.waitForTimeout(1500);
await mutate(`(s) => {
  const list = (n) => s.lists.find((x) => x.displayName === n);
  const add = (n, fields) => { const l = list(n); l.items.push({ id: String(l.nextItem++), fields }); };
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const c1 = list('PP Clients').items[0].fields.Key, c2 = list('PP Clients').items[1].fields.Key, c3 = list('PP Clients').items[2].fields.Key;
  add('PP Leads', { Key: 'L1', Title: 'Bright Bakes', Kind: 'business', Status: 'open', Owner: 'Demo User' });
  add('PP Proposals', { Key: 'P1', Ref: 'PR-1', Title: 'Tax planning', LeadKey: 'L1', CreatedBy: 'Demo User', Created: d(-12) });
  add('PP Proposal Versions', { Key: 'V1', ProposalKey: 'P1', Version: 1, Status: 'sent', SentOn: d(-9) + 'T10:00:00Z', FirstYearGross: 1200, ValidUntil: d(30) });
  add('PP Proposals', { Key: 'P2', Ref: 'PR-2', Title: 'Bookkeeping', ClientKey: c1, CreatedBy: 'Sam', Created: d(-20) });
  add('PP Proposal Versions', { Key: 'V2', ProposalKey: 'P2', Version: 1, Status: 'accepted', AcceptedAt: d(-6), FirstYearGross: 2400 });
  add('PP Engagements', { Key: 'E2', Ref: 'EL-2', ProposalKey: 'P2', ClientKey: c1, Status: 'out', SentOn: d(-3) + 'T09:00:00Z' });
  add('PP Proposals', { Key: 'P3', Ref: 'PR-3', Title: 'Payroll', LeadKey: 'L1', CreatedBy: 'Demo User', Created: d(-1) });
  add('PP Proposal Versions', { Key: 'V3', ProposalKey: 'P3', Version: 1, Status: 'draft', Updated: d(-1) });
  add('PP Proposals', { Key: 'P4', Ref: 'PR-4', Title: 'Annual accounts', ClientKey: c2, CreatedBy: 'Sam', Created: d(-30) });
  add('PP Proposal Versions', { Key: 'V4', ProposalKey: 'P4', Version: 1, Status: 'accepted', FirstYearGross: 900 });
  add('PP Onboardings', { Key: 'B4', Ref: 'ON-4', ProposalKey: 'P4', ClientKey: c2, Status: 'active', Created: d(-8) + 'T09:00:00Z' });
  add('PP Proposals', { Key: 'P5', Ref: 'PR-5', Title: 'VAT returns', ClientKey: c3, CreatedBy: 'Demo User', Created: d(-40) });
  add('PP Proposal Versions', { Key: 'V5', ProposalKey: 'P5', Version: 1, Status: 'accepted', FirstYearGross: 600 });
  add('PP Onboardings', { Key: 'B5', Ref: 'ON-5', ProposalKey: 'P5', ClientKey: c3, Status: 'activated', ActivatedOn: d(-4) + 'T09:00:00Z', Created: d(-20) });
  add('PP Proposals', { Key: 'P6', Ref: 'PR-6', Title: 'Old one', LeadKey: 'L1', Created: d(-90) });
  add('PP Proposal Versions', { Key: 'V6', ProposalKey: 'P6', Version: 1, Status: 'rejected' });
}`);
await page.reload(); await page.waitForTimeout(3000);

check('Proposals button lit', (await page.locator('.rail-btn[aria-current="page"]').innerText()).trim() === 'Proposals');
check('head', await page.locator('.pb-page .jb-head h1').innerText() === 'Proposals');
const st = (await page.locator('.jb-stats').innerText()).replace(/\s+/g, ' ');
check('stats: £1,200 undecided, 2 on you, 3 on client, 1 new client', /£1,200 proposed, not decided/.test(st) && /2 waiting on you/.test(st) && /3 waiting on client/.test(st) && /1 became clients/.test(st), st);
const heads = await page.locator('.pb-col .jb-col-h h3').allInnerTexts();
check('six steps', heads.join('|') === 'Draft|Sent|Accepted|Letter out|Onboarding|Client', heads.join('|'));
const waits = await page.locator('.pb-wait').allInnerTexts();
check('each says who it waits on', waits.join('|') === 'Waiting on you|Waiting on client|Waiting on you|Waiting on client|Waiting on both|Last 30 days', waits.join('|'));
const col = (n) => page.locator(`.pb-col[aria-label="${n}"]`);
const sent = (await col('Sent').innerText()).replace(/\s+/g, ' ');
check('sent: no reply after 9 days, Chase', /Bright Bakes/.test(sent) && /Sent 9 days, no reply/.test(sent) && /£1,200/.test(sent) && /Chase/.test(sent), sent);
check('sent card is marked stuck', await col('Sent').locator('.pb-card.stuck').count() === 1);
check('letter out: 3 days, Open letter', /Sent 3 days ago/.test(await col('Letter out').innerText()) && await col('Letter out').locator('a[href="#/sales/engagement/E2"]').count() === 1);
check('onboarding 8 days', /8 days in onboarding/.test(await col('Onboarding').innerText()));
check('new client in Client', await col('Client').locator('.pb-card').count() === 1);
check('draft: Finish', /Finish/.test(await col('Draft').innerText()));
check('rejected proposals are left off', await page.getByText('Old one').count() === 0);
await page.screenshot({ path: `${base}/sales/proposals.png` });

const menu = page.locator('.rail-slot .jb-menu');
const qf = (await menu.locator('.jb-qf').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).join('|');
check('quick filters', qf === 'Waiting on me 2|Waiting on client 3|Mine 3|Stuck 7+ days 2', qf);
await menu.getByRole('button', { name: /^Stuck 7\+ days,/ }).click(); await page.waitForTimeout(300);
check('stuck filter', await page.locator('.pb-card').count() === 2);
await menu.getByRole('button', { name: /^Stuck 7\+ days,/ }).click();
const also = (await menu.locator('.pb-also').innerText()).replace(/\s+/g, ' ');
check('Also here links', /Existing clients without a letter/.test(also) && /File a letter made elsewhere/.test(also) && /Services and pricing/.test(also) && /Letter and proposal settings/.test(also), also);

await menu.getByRole('button', { name: 'List' }).click(); await page.waitForTimeout(400);
const groups = await page.locator('.jb-list .jb-gh h3').allInnerTexts();
check('list view grouped by step', groups.join('|') === 'Draft|Sent|Letter out|Onboarding|Client', groups.join('|'));
await menu.getByRole('button', { name: 'Board' }).click();

await page.getByRole('link', { name: 'Every proposal' }).click(); await page.waitForTimeout(1200);
check('every proposal: the full table', page.url().includes('#/sales/proposals/all') && await page.locator('table.grid tbody tr').count() >= 5);
await page.goto(url('#/sales/proposals')); await page.waitForTimeout(1200);
await col('Letter out').getByRole('link', { name: 'Open letter' }).click(); await page.waitForTimeout(1200);
check('a card action opens the letter', page.url().includes('#/sales/engagement/E2'));

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('#/sales/proposals')); await page.waitForTimeout(1800);
check('phone: controls fold away, no sideways page scroll', await page.locator('details.jb-fold').count() === 1 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
