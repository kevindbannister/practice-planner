// Working papers › Debtors › Aged debtors report: worked out from the invoices (as read from Xero), with the ageing columns,
// what's been paid since, and a bad debt column that writes the journal into Journals.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });
const out = process.env.E2E_OUT || '/tmp';

await page.goto(url('#/papers/C1')); await page.waitForTimeout(2500);
const period = await page.locator('.paper-year select').inputValue();
// the invoices as a Xero refresh saves them
await page.evaluate((period) => {
  const l = window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Paper Lines');
  const add = (Code, Detail, Amount, f) => l.items.push({ id: String(l.nextItem++), fields: { Key: `PL-AG-${l.nextItem}`, ClientKey: 'C1', PeriodEnd: period, SectionKey: 'debtors', SubKey: 'aged', Code, Detail, Amount, Figures: JSON.stringify(f) } });
  const back = (n) => { const d = new Date(`${period}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  add('INV-1001', 'Ashford Fireplaces', 1200, { date: back(300), due: back(270), total: 1200, vat: 200 });
  add('INV-1050', 'Ashford Fireplaces', 600, { date: back(20), due: back(-10), total: 600, vat: 100, after: 600, afterOn: back(-25) });
  add('INV-1040', 'Hythe Homes', 480, { date: back(75), due: back(45), total: 480, vat: 80 });
  add('CN-7', 'Rye Building Supplies', -90, { date: back(10), total: -90, credit: true });
  localStorage.setItem('pp.demo', JSON.stringify(window.__fakeGraph.state));
}, period);
await page.goto(url(`#/papers/C1/${period}?section=debtors&sub=aged`)); await page.reload(); await page.waitForTimeout(2500);
const rep = page.getByRole('region', { name: 'Aged debtors report' });
check('report shows', await rep.count() === 1);
check('total owed', /2,?190/.test(await rep.locator('.aged-stats').innerText()), await rep.locator('.aged-stats').innerText());
check('over 90 days', (await rep.locator('.aged-stats > span', { hasText: 'Over 90 days' }).innerText()).includes('1,200') || (await rep.locator('.aged-stats > span', { hasText: 'Over 90 days' }).innerText()).includes('1200'));
check('paid since the year end shown', (await rep.locator('.aged-item', { hasText: 'INV-1050' }).innerText()).includes('✔'));
check('customer in credit marked', await rep.locator('.aged-contact', { hasText: 'Rye Building Supplies' }).getByText('In credit').count() === 1);
check('no tick for a credit', await rep.getByRole('checkbox', { name: /CN-7/ }).count() === 0);

// tick the old invoice: written off, with VAT relief available
await rep.getByRole('checkbox', { name: 'Bad debt: INV-1001 Ashford Fireplaces' }).check(); await page.waitForTimeout(1500);
const vat = rep.getByRole('checkbox', { name: 'VAT relief on INV-1001' });
check('VAT relief can be claimed (over six months past due)', await vat.isEnabled());
await vat.check(); await page.waitForTimeout(1500);
const jr = rep.getByRole('region', { name: 'Bad debt journal' });
const jt = await jr.innerText();
check('journal: bad debts 1,000, VAT 200, debtors 1,200', /Bad debts[\s\S]*1,?000/.test(jt) && /VAT[\s\S]*200/.test(jt) && /Write off INV-1001/.test(jt), jt.slice(0, 300));
// the younger invoice: VAT relief not yet due; provide for it instead
await rep.getByRole('checkbox', { name: 'Bad debt: INV-1040 Hythe Homes' }).check(); await page.waitForTimeout(1500);
check('VAT relief not yet due for a 45-day-old debt', await rep.getByRole('checkbox', { name: 'VAT relief on INV-1040' }).isDisabled());
await rep.getByRole('combobox', { name: 'How to treat INV-1040' }).selectOption('provide'); await page.waitForTimeout(1500);
check('provision line', /Provision for doubtful debts[\s\S]*480/.test(await jr.innerText()));
await jr.getByRole('checkbox', { name: /customer in credit/ }).check(); await page.waitForTimeout(1500);
check('customers in credit moved to creditors', /Customers in credit[\s\S]*90/.test(await jr.innerText()));
await page.screenshot({ path: `${out}/aged-debtors.png`, fullPage: true });

// the journal is in Journals, and balances
await jr.getByRole('link', { name: /Bad debt journal/ }).click(); await page.waitForTimeout(1500);
const jl = await page.evaluate(({ period }) => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Paper Lines').items.map((i) => i.fields).filter((f) => f.ClientKey === 'C1' && f.PeriodEnd === period && f.SectionKey === 'journals' && f.SubKey === 'bad').map((f) => JSON.parse(f.Figures || '{}')), { period });
const dr = jl.reduce((a, f) => a + (f.dr || 0), 0), cr = jl.reduce((a, f) => a + (f.cr || 0), 0);
check('journal saved in Journals and balances', jl.length >= 6 && Math.abs(dr - cr) < 0.01, `${jl.length} lines ${dr} ${cr}`);
check('journal page points back to the report', await page.getByRole('link', { name: 'aged debtors report' }).count() >= 1);

// unticking everything empties the journal
await page.goto(url(`#/papers/C1/${period}?section=debtors&sub=aged`)); await page.waitForTimeout(1500);
await rep.getByRole('checkbox', { name: 'Bad debt: INV-1001 Ashford Fireplaces' }).uncheck(); await page.waitForTimeout(1500);
await rep.getByRole('checkbox', { name: 'Bad debt: INV-1040 Hythe Homes' }).uncheck(); await page.waitForTimeout(1500);
await jr.getByRole('checkbox', { name: /customer in credit/ }).uncheck(); await page.waitForTimeout(1500);
const left = await page.evaluate(({ period }) => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Paper Lines').items.filter((i) => i.fields.ClientKey === 'C1' && i.fields.PeriodEnd === period && i.fields.SectionKey === 'journals' && i.fields.SubKey === 'bad').length, { period });
check('unticking removes the journal', left === 0, String(left));

// ask the client
await rep.locator('.aged-item', { hasText: 'INV-1040' }).getByRole('button', { name: 'Ask' }).click(); await page.waitForTimeout(1500);
const q = await page.evaluate(({ period }) => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Paper Lines').items.map((i) => i.fields).filter((f) => f.ClientKey === 'C1' && f.PeriodEnd === period && f.SectionKey === 'queries').map((f) => f.Detail), { period });
check('Ask adds a query for the principal', q.some((d) => /Hythe Homes.*INV-1040/.test(d)));

// phone width
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
check('no sideways scroll at phone width', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 392);
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
