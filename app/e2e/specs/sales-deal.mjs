// One deal with its lead on the same page: the stage stepper, the next step, the timeline log, details saved on blur,
// the steps from deal to client, the lead card and the menu of the lead's other deals.
import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1440, height: 1000 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const mutate = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); (${fn})(s); localStorage.setItem('pp.demo', JSON.stringify(s)); })()`);
const demo = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); return (${fn})(s); })()`);
const opp = (k) => demo(`(s) => s.lists.find((x) => x.displayName === 'PP Opportunities').items.find((i) => i.fields.Key === '${k}').fields`);

await page.goto(url('#/sales')); await page.waitForTimeout(1500);
await mutate(`(s) => {
  const list = (n) => s.lists.find((x) => x.displayName === n);
  const add = (n, fields) => { const l = list(n); l.items.push({ id: String(l.nextItem++), fields }); };
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  add('PP Leads', { Key: 'L1', Title: 'Bright Bakes', Kind: 'business', Status: 'open', Owner: 'Demo User', Source: 'Referral', ContactName: 'Jo', Email: 'jo@brightbakes.example', Phone: '07700 900123', Notes: 'Two shops', Received: d(-6), Created: d(-6) });
  add('PP Opportunities', { Key: 'O1', Title: 'Annual accounts', LeadKey: 'L1', Stage: 'new', Value: 1800, Owner: 'Demo User', FollowUp: d(-3), NextAction: 'Call about bank access', StageSince: d(-6) + 'T09:00:00Z', Created: d(-6), Order: 1, Outcome: 'open' });
  add('PP Opportunities', { Key: 'O4', Title: 'Tax planning', LeadKey: 'L1', Stage: 'sent', Value: 1200, Owner: 'Demo User', Created: d(-2), Outcome: 'open' });
  add('PP Activities', { Key: 'A1', LeadKey: 'L1', OppKey: 'O1', Type: 'call', Title: 'Phone call: Annual accounts', Summary: 'Wants accounts and a VAT check', At: d(-5) + 'T10:00:00Z', Actor: 'Demo User', Source: 'sales' });
}`);
await page.goto(url('#/sales/opp/O1')); await page.reload(); await page.waitForTimeout(3000);

check('back to the pipeline', await page.locator('a.dp-back[href="#/sales/pipeline"]').count() === 1);
check('title', await page.locator('.dp-head h1').innerText() === 'Annual accounts');
const line = (await page.locator('.dp-line').innerText()).replace(/\s+/g, ' ');
check('line: lead, source, owner, fee', /Bright Bakes · lead · referral · owner Demo User · £1,800 a year/.test(line), line);
check('Pipeline button is lit in the menu', (await page.locator('.rail-btn[aria-current="page"]').innerText()).trim() === 'Pipeline');
const steps = await page.locator('.dp-stp').allInnerTexts();
check('stepper: the eight real stages', steps.length === 8 && steps[0].trim() === 'New lead' && steps[3].trim() === 'Discovery / requirements' && steps[7].trim() === 'Accepted', steps.join('|'));
check('days in stage', /6 days in New lead/.test(await page.locator('.dp-sh').innerText()));
check('next step: late chip', /3 days late/.test(await page.locator('section[aria-label="Next step"]').innerText()));
const tl = (await page.locator('section[aria-label="Timeline"]').innerText()).replace(/\s+/g, ' ');
check('timeline shows the earlier call', /Phone call/.test(tl) && /Wants accounts and a VAT check/.test(tl), tl.slice(0, 200));
const menu = page.locator('.rail-slot .jb-menu');
const md = (await menu.innerText()).replace(/\s+/g, ' ');
check("menu lists the lead's deals", /Annual accounts £1,800/.test(md) && /Tax planning £1,200/.test(md) && /Another deal/.test(md), md);
const ck = await page.locator('.dp-ck li').allInnerTexts();
check('from deal to client: four steps', ck.length === 4 && /Proposal/.test(ck[0]) && /Engagement letter signed/.test(ck[1]) && /Link to a client/.test(ck[2]) && /Onboarding/.test(ck[3]), ck.join('|'));
const lc = (await page.locator('section[aria-label="Bright Bakes"]').innerText()).replace(/\s+/g, ' ');
check('lead card: contact and buttons', /Jo · jo@brightbakes.example · 07700 900123/.test(lc) && /Edit lead/.test(lc), lc);
await page.screenshot({ path: `${base}/sales/deal.png`, fullPage: true });

// move by clicking a stage
await page.locator('.dp-stp', { hasText: 'Qualified' }).click(); await page.waitForTimeout(1200);
check('clicking a stage moves the deal', (await opp('O1')).Stage === 'qualified');
check('and the stepper follows', /Qualified/.test(await page.locator('.dp-stp[aria-current="step"]').innerText()));

// next step saved on blur
const what = page.getByRole('textbox', { name: 'Next step', exact: true });
await what.fill('Send the engagement pack'); await page.locator('.dp-head h1').click(); await page.waitForTimeout(1000);
check('next step saves when you leave the box', (await opp('O1')).NextAction === 'Send the engagement pack');

// log an email with a new next step
await page.locator('.dp-kinds button', { hasText: 'Email' }).click();
await page.getByRole('textbox', { name: 'What happened' }).fill('Sent the fee summary');
await page.getByRole('textbox', { name: 'New next step', exact: true }).fill('Check they got it');
const soon = await page.evaluate(() => new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10));
await page.getByLabel('New next step by').fill(soon);
await page.getByRole('button', { name: 'Log' }).click(); await page.waitForTimeout(1500);
const o1 = await opp('O1');
check('logging sets last contact, next step and date', o1.NextAction === 'Check they got it' && o1.FollowUp === soon && !!o1.LastContact, JSON.stringify([o1.NextAction, o1.FollowUp, o1.LastContact]));
check('and it shows on the timeline', /Sent the fee summary/.test(await page.locator('section[aria-label="Timeline"]').innerText()));
check('next step box shows the new step', await what.inputValue() === 'Check they got it');

// details on blur
await page.getByRole('textbox', { name: 'Annual fee' }).fill('2,100'); await page.locator('.dp-head h1').click(); await page.waitForTimeout(1000);
check('fee saves on blur', Number((await opp('O1')).Value) === 2100);
const audit = await demo(`(s) => s.lists.find((x) => x.displayName === 'PP Sales Audit Trail').items.filter((i) => i.fields.EntityKey === 'O1' && i.fields.Action === 'edited').length`);
check('with audit lines', audit >= 2, String(audit));

// lead notes on blur
await page.getByRole('textbox', { name: 'Lead notes' }).fill('Two shops, VAT registered'); await page.locator('.dp-head h1').click(); await page.waitForTimeout(1000);
check('lead notes save on blur', (await demo(`(s) => s.lists.find((x) => x.displayName === 'PP Leads').items.find((i) => i.fields.Key === 'L1').fields.Notes`)) === 'Two shops, VAT registered');

// mark lost, then reopen, then won
await page.getByRole('button', { name: 'Mark lost' }).click();
await page.getByRole('combobox', { name: 'Reason lost' }).selectOption('Price');
await page.getByRole('button', { name: 'Confirm' }).click(); await page.waitForTimeout(1200);
check('mark lost with a reason', (await opp('O1')).Outcome === 'lost' && /Lost · Price/.test(await page.locator('.dp-acts').innerText()));
await page.getByRole('button', { name: 'Reopen' }).click(); await page.waitForTimeout(1200);
check('reopen', (await opp('O1')).Outcome === 'open');
await page.getByRole('button', { name: 'Mark won' }).click(); await page.waitForTimeout(1200);
check('mark won', (await opp('O1')).Outcome === 'won' && (await opp('O1')).Stage === 'accepted');

// another deal from the menu
await menu.getByRole('button', { name: 'Another deal' }).click();
await menu.getByRole('textbox', { name: 'Another deal' }).fill('Payroll'); await menu.getByRole('button', { name: 'Add' }).click(); await page.waitForTimeout(1500);
check('another deal opens the new deal', /#\/sales\/opp\//.test(page.url()) && await page.locator('.dp-head h1').innerText() === 'Payroll');
check('for the same lead', /Bright Bakes · lead/.test(await page.locator('.dp-line').innerText()));

// phone
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('#/sales/opp/O4')); await page.waitForTimeout(1800);
check('phone: menu folds away, no sideways scroll', await page.locator('details.jb-fold').count() === 1 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: `${base}/sales/deal-phone.png`, fullPage: true });

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
