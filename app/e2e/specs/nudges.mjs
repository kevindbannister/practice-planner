// Notifications you can answer: "For you" in the bell, each with buttons that deal with it there and then. "Already done" opens the job's
// own finish step, "Remind me tomorrow" puts it off, × clears it, reminders set on a job come back at their time, and the types can be chosen.
import { boot, url } from '../harness.mjs';
import { mkdirSync } from 'node:fs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 950 });
mkdirSync(`${base}/nudges`, { recursive: true });
const bell = () => page.locator('button.bell');
const items = () => page.locator('.alerts-panel .nz-item');
const total = async () => Number(await page.locator('.alerts-panel .nz-n').innerText());
const openBell = async () => { if (!(await page.locator('.alerts-panel').count())) { await bell().click(); await page.waitForTimeout(400); } };
const closeBell = async () => { if (await page.locator('.alerts-panel').count()) { await bell().click(); await page.waitForTimeout(200); } };

await page.goto(url('#/')); await page.waitForTimeout(2500);
await openBell();
const n0 = await total();
check('the bell has "For you" with notifications', await page.locator('.alerts-panel .nz').count() === 1 && n0 > 0, `${n0}`);
const first = items().first();
check('each has an Already done button first, then Remind me tomorrow', (await first.locator('.nz-btn').allInnerTexts()).join('|') === 'Already done|Remind me tomorrow', (await first.locator('.nz-btn').allInnerTexts()).join('|'));
await page.screenshot({ path: `${base}/nudges/bell.png` });

// Remind me tomorrow: gone until then, and remembered
const k1 = await first.getAttribute('data-key');
await first.locator('.nz-btn', { hasText: 'Remind me tomorrow' }).click(); await page.waitForTimeout(900);
check('Remind me tomorrow puts it off', await page.locator(`.alerts-panel .nz-item[data-key="${k1}"]`).count() === 0 && await total() === n0 - 1);
await page.reload(); await page.waitForTimeout(2500); await openBell();
check('and is remembered', await page.locator(`.alerts-panel .nz-item[data-key="${k1}"]`).count() === 0);

// × clears one
const k2 = await items().first().getAttribute('data-key');
await items().first().locator('.nz-x').click(); await page.waitForTimeout(900);
check('× clears one', await page.locator(`.alerts-panel .nz-item[data-key="${k2}"]`).count() === 0);

// Already done opens the job's own finish step
const job = items().filter({ has: page.locator('.nz-btn', { hasText: 'Already done' }) }).first();
const title = await job.locator('.nz-t').innerText();
await job.locator('.nz-btn', { hasText: 'Already done' }).click(); await page.waitForTimeout(1200);
const finish = page.locator('.complete-box');
check('Already done opens the job with its finish step', await finish.count() === 1 && await finish.isVisible(), title);
check('the finish step still asks its questions (nothing closed quietly)', /Finish this job|Complete/i.test(await finish.innerText()));
await page.screenshot({ path: `${base}/nudges/already-done.png` });

// Remind me on the job: a quick time shows as a chip; one set for now comes back in the bell
const rm = page.locator('.rm').first();
await rm.locator('button', { hasText: 'Remind me' }).click(); await page.waitForTimeout(300);
await rm.locator('.rm-quick button', { hasText: 'Tomorrow 9am' }).click(); await page.waitForTimeout(900);
check('a quick reminder shows on the job', await rm.locator('.rm-chip').count() === 1);
await rm.locator('button', { hasText: 'Remind me' }).click(); await page.waitForTimeout(300);
await rm.locator('input[aria-label="Note (optional)"]').fill('Chase the P11D figures');
const nowLocal = await page.evaluate(() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; });
await rm.locator('input[type="datetime-local"]').fill(nowLocal);
await rm.locator('.rm-line button', { hasText: 'Set' }).last().click(); await page.waitForTimeout(900);
check('two reminders on the job', await rm.locator('.rm-chip').count() === 2);
await page.screenshot({ path: `${base}/nudges/remind-me.png` });
await page.keyboard.press('Escape'); await page.waitForTimeout(400);
await openBell();
const rem = page.locator('.alerts-panel .nz-item.nz-reminder');
check('the reminder due now is in the bell, first, with its note', await rem.count() === 1 && /Chase the P11D figures/.test(await rem.innerText()) && (await items().first().getAttribute('class')).includes('nz-reminder'));
await rem.locator('.nz-btn', { hasText: 'Done' }).click(); await page.waitForTimeout(900);
check('Done clears the reminder', await page.locator('.alerts-panel .nz-item.nz-reminder').count() === 0);
await closeBell();

// a button pressed on a pop-up comes back to the planner in the address (when it had to reopen it)
await openBell();
const k3 = await items().first().getAttribute('data-key'); const before = await total();
await closeBell();
await page.goto(url(`#/actions?nudge=${encodeURIComponent(k3)}&act=snooze`)); await page.waitForTimeout(2200);
check('a pop-up button carried out from the address', !page.url().includes('nudge='));
await openBell();
check('and it took effect', await page.locator(`.alerts-panel .nz-item[data-key="${k3}"]`).count() === 0 && await total() === before - 1);
await closeBell();

// choosing the types
await page.goto(url('#/actions?tab=notify')); await page.waitForTimeout(2000);
const table = page.locator('.nz-table');
check('the types table shows', await table.count() === 1 && await table.locator('tbody tr:not(.nz-g)').count() === 5);
check('reminders are always in the bell', await page.locator('input[aria-label="My reminders in the bell"]').isDisabled());
await page.screenshot({ path: `${base}/nudges/settings.png` });
const missedBox = page.locator('input[aria-label="Deadline missed in the bell"]');
await missedBox.uncheck(); await page.waitForTimeout(1000);
await openBell();
check('turning a type off takes it out of the bell', await page.locator('.alerts-panel .nz-item.nz-dueMissed').count() === 0);
await closeBell();
await missedBox.check(); await page.waitForTimeout(1000);
await openBell();
check('and back on', await page.locator('.alerts-panel .nz-item.nz-dueMissed').count() > 0);
await closeBell();

// phone
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
await openBell();
const fits = await page.locator('.alerts-panel').evaluate((e) => e.getBoundingClientRect().right <= window.innerWidth + 1);
check('fits on a phone', fits);
await page.screenshot({ path: `${base}/nudges/phone.png` });
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
