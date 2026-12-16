// Companies House checks: a change of directors can be applied to the company's register (new officers added, leavers marked
// resigned on the date Companies House gives), not only marked as seen.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });
const NUM = '01234567';

// a company with one director, on the register and at (the demo's) Companies House
await page.goto(url('#/home')); await page.waitForTimeout(2000);
const company = await page.evaluate((num) => {
  const g = window.__fakeGraph; const list = (n) => g.state.lists.find((x) => x.displayName === n);
  const c = list('PP Clients').items.find((i) => i.fields.Status !== 'Archived').fields;
  Object.assign(c, { CompanyNumber: num, Kind: 'Ltd' });
  const off = list('PP CoSec Officers'); const now = new Date().toISOString();
  off.items.push({ id: String(off.nextItem++), fields: { Key: 'CO-e2e-1', ClientKey: c.Key, Role: 'director', Kind: 'individual', First: 'Sam', Last: 'Smith', Status: 'current', Source: 'ch', Created: now, Updated: now } });
  localStorage.setItem('pp.demo', JSON.stringify(g.state));
  localStorage.setItem('pp.demo.ch', JSON.stringify({ profiles: { [num]: { company_name: c.Title.toUpperCase(), company_number: num, company_status: 'active' } }, officers: { [num]: [{ name: 'SMITH, Sam', officer_role: 'director' }] }, checks: 0 }));
  return c.Title;
}, NUM);
await page.reload(); await page.waitForTimeout(2000);

const runCheck = async () => { await page.getByRole('button', { name: 'Check now' }).click(); await page.waitForTimeout(400); await page.getByRole('button', { name: 'Check now' }).waitFor({ timeout: 60000 }); await page.waitForTimeout(1200); };
await page.goto(url('#/settings/companies-house')); await page.waitForTimeout(2500);
await runCheck(); // the first check notes who is there

// at Companies House: Sam Smith resigns and Jordan Example is appointed
await page.evaluate((num) => { const s = JSON.parse(localStorage.getItem('pp.demo.ch')); s.officers[num] = [{ name: 'SMITH, Sam', officer_role: 'director', resigned_on: '2026-12-01' }, { name: 'EXAMPLE, Jordan', officer_role: 'director' }]; localStorage.setItem('pp.demo.ch', JSON.stringify(s)); }, NUM);
await runCheck();

const flag = page.locator('.ch-item', { hasText: 'Directors and officers changed' }).first();
check('the change of directors is found', await flag.count() === 1, (await page.locator('.ch-item strong').allInnerTexts()).join(' | '));
const text = await flag.innerText();
check('it says who joined and who left', /Added: Jordan Example \(director\)/.test(text) && /No longer listed: Sam Smith \(director\)/.test(text), text);
check('besides Mark as seen, it offers to update the register', await flag.getByRole('button', { name: 'Mark as seen' }).count() === 1 && await flag.getByRole('button', { name: 'Update the register' }).count() === 1);

await flag.getByRole('button', { name: 'Update the register' }).click(); await page.waitForTimeout(2500);
const reg = await page.evaluate((name) => {
  const g = window.__fakeGraph; const list = (n) => g.state.lists.find((x) => x.displayName === n);
  const c = list('PP Clients').items.map((i) => i.fields).find((f) => f.Title === name);
  return {
    officers: list('PP CoSec Officers').items.map((i) => i.fields).filter((f) => f.ClientKey === c.Key).map((f) => `${f.First} ${f.Last}|${f.Status}|${f.ResignedOn || ''}`),
    flag: list('PP Companies House Changes').items.map((i) => i.fields).find((f) => f.ClientKey === c.Key && f.Type === 'officers'),
  };
}, company);
check('the new director is added to the register', reg.officers.includes('Jordan Example|current|'), reg.officers.join(', '));
check('the director who left is marked resigned, on Companies House\'s date', reg.officers.includes('Sam Smith|resigned|2026-12-01'), reg.officers.join(', '));
check('the check is recorded as applied', reg.flag?.Status === 'Applied', reg.flag?.Status);
await page.locator('summary', { hasText: 'Earlier changes' }).click(); await page.waitForTimeout(300);
const msg = await page.locator('.ch-item', { hasText: 'Directors and officers changed' }).first().innerText().catch(() => '');
check('under Earlier changes it is Applied and says what changed', /Applied/.test(msg) && /Register updated: added 1 officer and marked 1 officer as resigned/.test(msg), msg);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/ch-officers.png` });

// the next check doesn't raise the same change again
await runCheck();
check('the same change isn\'t raised again', await page.locator('.ch-item', { hasText: 'Directors and officers changed' }).filter({ has: page.getByRole('button', { name: 'Update the register' }) }).count() === 0);

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
