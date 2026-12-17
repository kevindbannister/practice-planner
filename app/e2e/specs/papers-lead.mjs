// Working papers: a lead schedule line opens its schedule on a page of its own, with a way back to the lead.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });
const out = process.env.E2E_OUT || '/tmp';

await page.goto(url('#/papers/C1')); await page.waitForTimeout(2500);
await page.getByRole('button', { name: /Debtors and prepayments/ }).first().click(); await page.waitForTimeout(800);
const lead = page.getByRole('region', { name: 'Debtors and prepayments lead schedule' });
check('lead schedule shows', await lead.count() === 1);
check('lead page no longer stacks every schedule underneath', await page.locator('.wp-body .card-title', { hasText: 'Trade debtors' }).count() === 0);
check('other working listed as links', await page.getByRole('region', { name: 'Other working' }).getByRole('link', { name: /Aged debtors report/ }).count() === 1);
await page.screenshot({ path: `${out}/papers-lead.png` });

await lead.getByRole('button', { name: /Trade debtors/ }).first().click(); await page.waitForTimeout(1000);
check('clicking a line opens its own page', /section=debtors&sub=trade/.test(page.url()), page.url());
check('crumb shows the lead then the schedule', /Debtors and prepayments\s*›\s*Trade debtors/.test(await page.locator('.wp-crumbs').innerText()));
check('lead table hidden on the schedule page', await lead.count() === 0);
check('next schedule link', await page.getByRole('link', { name: /Prepayments/ }).count() >= 1);
await page.screenshot({ path: `${out}/papers-sub.png` });

await page.getByRole('link', { name: 'Back to the lead schedule' }).click(); await page.waitForTimeout(800);
check('back to the lead', await lead.count() === 1 && !/sub=/.test(page.url()));
await lead.getByRole('button', { name: /Trade debtors/ }).first().click(); await page.waitForTimeout(800);
await page.goBack(); await page.waitForTimeout(800);
check('browser Back returns to the lead', await lead.count() === 1);

await page.getByRole('link', { name: /Aged debtors report/ }).click(); await page.waitForTimeout(800);
check('other working opens on its own page', /sub=aged/.test(page.url()));
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
