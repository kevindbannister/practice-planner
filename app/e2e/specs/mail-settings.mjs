import { boot, url } from '../harness.mjs';
import { mkdirSync } from 'node:fs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 900 });
mkdirSync(`${base}/mail`, { recursive: true });
const folderNames = async () => (await page.locator('.mail-folders li:not(.mail-clients-view) .ellipsis').allInnerTexts());

await page.goto(url('#/comms')); await page.waitForTimeout(3000);
check('mailbox lists every folder at first', (await folderNames()).includes('Junk Email') && (await folderNames()).includes('Clients 2025'), (await folderNames()).join(', '));
check('messages grouped by day with sender initials', await page.locator('.mail-day').count() > 0 && await page.locator('.mail-row .mail-av').count() > 0);
await page.locator('.mail-row').first().click(); await page.waitForTimeout(1200);
check('reading pane shows the sender and actions', await page.locator('.mail-sender').count() === 1 && await page.getByRole('toolbar', { name: 'Message actions' }).count() === 1);
await page.screenshot({ path: `${base}/mail/mailbox.png` });

await page.getByRole('link', { name: 'Email settings' }).first().click(); await page.waitForTimeout(2000);
check('settings page opens', /#\/comms\/settings/.test(page.url()) && await page.getByRole('heading', { name: 'Email settings' }).count() === 1);
await page.getByRole('button', { name: 'Hide Deleted, Junk and Archive' }).click(); await page.waitForTimeout(400);
check('archive sub-folder hidden with its parent', /Hidden with the folder above/.test(await page.locator('.ms-row', { hasText: 'Clients 2025' }).innerText()));
await page.getByRole('switch', { name: 'Show Receipts' }).uncheck({ force: true }); await page.waitForTimeout(400);
await page.getByLabel('Message previews').uncheck(); await page.waitForTimeout(1800);
check('counts the shown folders', /Showing 3 of 8/.test(await page.locator('.ms-head').innerText()), await page.locator('.ms-head p').innerText());
await page.screenshot({ path: `${base}/mail/settings.png`, fullPage: true });

await page.goto(url('#/comms')); await page.waitForTimeout(2500);
const names = await folderNames();
check('menu shows only chosen folders', names.join(',') === 'Inbox,Drafts,Sent Items', names.join(','));
check('previews hidden', await page.locator('.mail-preview').count() === 0);
await page.getByRole('button', { name: /Show 5 hidden folders/ }).click();
check('hidden folders can be peeked at', (await folderNames()).includes('Receipts') && await page.locator('.mail-hidden-folder').count() === 5);
await page.reload(); await page.waitForTimeout(3000);
check('choice kept after reload', (await folderNames()).join(',') === 'Inbox,Drafts,Sent Items');

await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
check('phone: no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.locator('.mail-row').first().click(); await page.waitForTimeout(1000);
check('phone: reading pane alone', await page.locator('.mail-read').isVisible() && !(await page.locator('.mail-list').isVisible()));
await page.screenshot({ path: `${base}/mail/phone.png` });
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
