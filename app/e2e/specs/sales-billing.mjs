// Billing laid out like Jobs: the head and totals, the billing pages as menu links (with clients' tax reminders), the
// Xero and Adfin connection box with Refresh both, the one-line Xero notice, Needs doing and the tax reminders card.
import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1440, height: 940 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);

await page.goto(url('#/sales/billing')); await page.waitForTimeout(3000);
check('Billing button lit', (await page.locator('.rail-btn[aria-current="page"]').innerText()).trim() === 'Billing');
check('head', await page.locator('.bl-page .jb-head h1').innerText() === 'Billing');
const st = (await page.locator('.jb-stats').innerText()).replace(/\s+/g, ' ');
check('five totals', /to invoice/.test(st) && /billing a month/.test(st) && /awaiting payment/.test(st) && /overdue/.test(st) && /collected, 30 days/.test(st), st);
const menu = page.locator('.rail-slot .jb-menu');
const tabs = (await menu.locator('.bl-tabs a').allInnerTexts()).map((x) => x.replace(/\s+\d+$/, '').trim());
check('pages as menu links', tabs.join('|') === "Overview|To invoice|Recurring|Collections|Billed v agreed|Clients' tax reminders", tabs.join('|'));
check('overview is lit', (await menu.locator('.bl-tabs a[aria-current="page"]').innerText()).trim() === 'Overview');
const conn = (await menu.locator('.bl-conn').innerText()).replace(/\s+/g, ' ');
check('connections box: Xero and Adfin, Refresh both', /Xero/.test(conn) && /Adfin/.test(conn) && /Refresh both/.test(conn), conn);
check('one-line Xero notice', await page.locator('.bl-note').count() === 1);
check('needs doing and tax reminders cards', await page.locator('section[aria-label="Needs doing"]').count() === 1 && await page.locator("section[aria-label=\"Clients' tax reminders\"] a[href='#/comms/payments']").count() === 1);
await page.screenshot({ path: `${base}/sales/billing.png` });

await menu.getByRole('link', { name: /^To invoice/ }).click(); await page.waitForTimeout(1000);
check('To invoice opens from the menu', page.url().includes('#/sales/billing/invoice') && /To invoice/.test(await page.locator('.jb-sub').innerText()) && (await page.locator('.rail-btn[aria-current="page"]').innerText()).trim() === 'Billing');
check('no Xero notice on To invoice', await page.locator('.bl-note').count() === 0);
await menu.getByRole('link', { name: /^Recurring/ }).click(); await page.waitForTimeout(1000);
check('Recurring opens', page.url().includes('#/sales/billing/recurring') && (await menu.locator('.bl-tabs a[aria-current="page"]').innerText()).trim() === 'Recurring');
await page.locator('.bl-stat', { hasText: 'awaiting payment' }).click(); await page.waitForTimeout(800);
check('a total opens its page', page.url().includes('#/sales/billing/collect'));
await menu.getByRole('link', { name: /Clients' tax reminders/ }).click(); await page.waitForTimeout(1200);
check("tax reminders open", page.url().includes('#/comms/payments'));

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(url('#/sales/billing')); await page.waitForTimeout(1800);
check('phone: menu folds away, no sideways page scroll', await page.locator('details.jb-fold').count() === 1 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
