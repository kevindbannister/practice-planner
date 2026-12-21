import { boot, url } from '../harness.mjs';
import { mkdirSync } from 'node:fs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 900 });
mkdirSync(`${base}/easy`, { recursive: true });

// Snooze is off until the practice turns it on
await page.goto(url('#/jobs')); await page.waitForTimeout(2500);
await page.locator('.jb-more').first().click(); await page.waitForTimeout(300);
check('no Snooze while the setting is off', !(await page.locator('.jb-qm [role=menuitem]').allInnerTexts()).some((t) => /Snooze/.test(t)));
await page.keyboard.press('Escape');

await page.goto(url('#/settings/work')); await page.waitForTimeout(1500);
const box = page.locator('section[aria-labelledby=snz-h] input[type=checkbox]');
check('snooze setting on the work settings page', await box.count() === 1 && !(await box.isChecked()));
await box.check(); await page.waitForTimeout(800);

await page.goto(url('#/jobs')); await page.waitForTimeout(2000);
const total = Number(await page.locator('.jb-stat b').first().innerText());
await page.locator('.jb-more').first().click(); await page.waitForTimeout(300);
await page.locator('.jb-qm [role=menuitem]', { hasText: 'Snooze' }).click(); await page.waitForTimeout(300);
check('snooze form opens', await page.locator('.jb-snzf').count() === 1);
await page.getByLabel("Why it's snoozed").fill('Out for signing');
await page.screenshot({ path: `${base}/easy/snooze-form.png` });
await page.locator('.jb-snzf button', { hasText: /^Snooze$/ }).click(); await page.waitForTimeout(1200);
const after = Number(await page.locator('.jb-stat b').first().innerText());
const snz = page.locator('.jb-snz');
check('snoozed job leaves the list and the count shows', after === total - 1 && /^1\s*snoozed/.test(await snz.textContent()), `${total} -> ${after}, ${await snz.count() ? await snz.innerText() : 'none'}`);
await snz.click(); await page.waitForTimeout(500);
check('showing snoozed brings it back', Number(await page.locator('.jb-stat b').first().innerText()) === total && await page.locator('text=Out for signing').count() > 0);
await page.screenshot({ path: `${base}/easy/snoozed.png` });

// Multi-status filter
await page.locator('.rail-extra .jb-tpbtn[aria-labelledby^="jb-status"]').click(); await page.waitForTimeout(200);
const labels = page.locator('.jb-tpl label');
check('status is a tick list', await labels.count() >= 3, String(await labels.count()));
await labels.nth(0).click(); await labels.nth(1).click(); await page.waitForTimeout(300);
check('two statuses ticked reads as a count', /^2 statuses$/.test((await page.locator('#jb-status-v').innerText()).trim()));
await page.keyboard.press('Escape');

// Deadline calendar
await page.goto(url('#/plan/deadlines')); await page.waitForTimeout(2000);
await page.getByRole('button', { name: 'Calendar' }).click(); await page.waitForTimeout(500);
check('calendar month grid shows', await page.locator('.dl-cal-grid').count() === 1 && await page.locator('.dl-cal-grid tbody tr').count() >= 4);
await page.screenshot({ path: `${base}/easy/calendar.png` });
const item = page.locator('.dl-cal-grid .dl-day:not([disabled])').first();
if (await item.count()) { await item.click(); await page.waitForTimeout(300); check('picking a day lists its deadlines', await page.locator('.dl-cal-day').count() === 1); }
await page.reload(); await page.waitForTimeout(2000);
check('calendar layout is remembered', await page.locator('.dl-cal-grid').count() === 1);

// Phone: no sideways scroll on the calendar
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
check('phone: calendar has no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: `${base}/easy/calendar-phone.png`, fullPage: true });

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
