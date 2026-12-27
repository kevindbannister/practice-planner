import { boot, url } from '../harness.mjs';
import { mkdirSync } from 'node:fs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 900 });
mkdirSync(`${base}/plan`, { recursive: true });
const ex = page.locator('.rail-extra');
const cards = ex.locator('.pl-un > .pl-cards > .pl-card');

await page.goto(url('#/plan')); await page.waitForTimeout(2500);
check('Plan opens with the Jobs-style heading and totals', await page.locator('.pl-head h1', { hasText: 'Plan' }).count() === 1 && await page.locator('.pl-head .jb-stat').count() >= 4);
const btns = (await page.locator('.rail .rail-btn > span').allInnerTexts()).map((t) => t.trim());
check('calendar views are buttons in the menu', btns.join('|') === 'Today|Week|Month|6 weeks', btns.join('|'));
check('the Week button is lit', (await page.locator('.rail-btn[aria-current]').innerText()).trim() === 'Week');
const links = (await page.locator('.rail .rail-link .rail-name').allInnerTexts()).map((t) => t.trim());
check('Deadlines and Timesheet stay as pages', links.includes('Deadlines') && links.includes('Timesheet'), links.join('|'));
check('the unplanned work sits in the menu, not beside the week', await ex.locator('.pl-un').count() === 1 && await page.locator('.plan-body .tray').count() === 0);
const n = await cards.count();
check('unplanned jobs show as Jobs cards', n > 0 && await cards.first().locator('.jb-cn').count() === 1 && await cards.first().locator('.jb-dl').count() === 1, String(n));
check('quick filters: All, Late, This week', (await ex.locator('.pl-quick .jb-qf span').allInnerTexts()).join('|') === 'All|Late|This week');
check('quick filter labels fit', await page.evaluate(() => [...document.querySelectorAll('.pl-quick .jb-qf span')].every((x) => x.scrollWidth <= x.clientWidth)));
check('cards fit the menu', await page.evaluate(() => [...document.querySelectorAll('.pl-card')].slice(0, 10).every((c) => c.scrollWidth <= c.clientWidth + 1)));
await page.screenshot({ path: `${base}/plan/week.png` });

{
  const late = ex.locator('.pl-quick .jb-qf', { hasText: 'Late' });
  const k = Number(await late.locator('b').innerText());
  await late.click(); await page.waitForTimeout(300);
  check('Late shows only its cards, with a chip', await cards.count() === Math.min(k, 60) && await page.locator('.pl-active .jb-ac', { hasText: 'Unplanned' }).count() === 1, `${k} vs ${await cards.count()}`);
  await ex.locator('.pl-quick .jb-qf', { hasText: 'All' }).click(); await page.waitForTimeout(300);
}

// Plan › puts the first card on a day. At the weekend this week's working days are past and there's nowhere to plan it, so look at next week.
if (await cards.first().locator('.pl-plan').count() === 0) { await page.locator('button[aria-label="Next week"]').first().click(); await page.waitForTimeout(1500); }
{
  const name = (await cards.first().locator('.jb-cn').innerText()).trim();
  const before = await cards.count();
  await cards.first().locator('.pl-plan').click(); await page.waitForTimeout(1500);
  check('Plan › takes the card out of Unplanned', await cards.count() === before - 1, `${before} -> ${await cards.count()}`);
  check('… and puts it on a day', await page.locator('.hours .hblock', { hasText: name }).count() >= 1, name);
  check('… and says where', /planned for/.test(await page.locator('.toast').innerText().catch(() => '')));
  await page.locator('.toast button', { hasText: 'Undo' }).click(); await page.waitForTimeout(1500);
}

// drag a card from the menu onto a day
{
  const card = cards.first();
  const name = (await card.locator('.jb-cn').innerText()).trim();
  const from = await card.boundingBox();
  const col = await page.locator('.hours-col').nth(2).boundingBox();
  await page.mouse.move(from.x + 40, from.y + 20); await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y + 40, { steps: 5 });
  await page.mouse.move(col.x + col.width / 2, col.y + 120, { steps: 15 }); await page.waitForTimeout(200);
  await page.mouse.up(); await page.waitForTimeout(1500);
  await page.screenshot({ path: `${base}/plan/week-planned.png` });
  check('a card drags from the menu onto a day', await page.locator('.hours-col').nth(2).locator('.hblock', { hasText: name }).count() >= 1, name);
}

// Arrange and filter
await ex.getByRole('button', { name: 'Arrange and filter' }).click(); await page.waitForTimeout(200);
check('Arrange opens with Show, Days as and the due range', await ex.locator('#pl-arrp').count() === 1 && await ex.locator('#pl-arrp').getByText('Days as').count() === 1 && await ex.getByLabel('Unplanned work due').count() === 1);
await ex.locator('#pl-arrp').getByRole('button', { name: 'Compliance' }).click(); await page.waitForTimeout(300);
check('Show: Compliance gives a chip that clears', await page.locator('.pl-active .jb-ac', { hasText: 'Compliance' }).count() === 1);
await page.keyboard.press('Escape');
await page.locator('.pl-active .jb-ac', { hasText: 'Compliance' }).getByRole('button').click(); await page.waitForTimeout(300);
check('… removed again', await page.locator('.pl-active .jb-ac').count() === 0);
await ex.getByLabel('Search unplanned work').fill('zzzz-nothing'); await page.waitForTimeout(300);
check('search narrows the cards', await cards.count() === 0 && await ex.getByText('Nothing here with this filter.').count() + await ex.getByText('Nothing waiting to be planned.').count() === 1);
await ex.getByLabel('Search unplanned work').fill(''); await page.waitForTimeout(300);
check('planned blocks are white Jobs-style cards', await page.evaluate(() => { const h = document.querySelector('.hours .hblock:not(.task):not(.done):not(.suggested):not(.prepared):not(.biz)'); return !h || getComputedStyle(h).backgroundColor === 'rgb(255, 255, 255)'; }));

await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url('#/plan')); await page.waitForTimeout(1500);
check('phone: unplanned strip stays on the page', await page.locator('.ustrip').count() === 1);
check('phone: no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: `${base}/plan/phone.png` });
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
