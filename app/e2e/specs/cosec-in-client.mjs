// Test page: Co Sec as a page of the client (Compliance › Co Sec), switched on per person in Settings › Appearance › Test pages.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 900 });
await page.goto(url('#/home')); await page.waitForTimeout(1500);
await page.evaluate(() => localStorage.setItem('pp.rail', '1')); await page.reload(); await page.waitForTimeout(2500);
const keys = await page.evaluate(() => {
  const L = Object.values(window.__fakeGraph.state.lists).find((l) => l.displayName === 'PP Clients');
  const f = (L.items || []).map((i) => i.fields);
  return { ltd: f.find((x) => x.Kind === 'Ltd')?.Key, ind: f.find((x) => x.Kind === 'Individual')?.Key };
});
const menu = () => page.locator('.cm-rail').innerText().catch(() => '');

// off (the default): nothing changes
await page.goto(url(`#/clients/${keys.ltd}/aml`)); await page.waitForTimeout(2000);
check('off by default: no Co Sec in the client menu', !/Co Sec/.test(await menu()));
await page.goto(url(`#/cosec/company/${keys.ltd}`)); await page.waitForTimeout(1800);
check('off: the Co Sec company page is where it was', page.url().includes(`#/cosec/company/${keys.ltd}`) && await page.locator('.cs-hero').count() === 1);
check('off: its Actions boxes hold their text (no title spilling out)', await page.evaluate(() => [...document.querySelectorAll('.ov-action')].every((a) => a.scrollHeight <= a.clientHeight + 1 && [...a.children].every((c) => c.getBoundingClientRect().bottom <= a.getBoundingClientRect().bottom + 1))));
await page.screenshot({ path: `${base}/cosec-actions.png` });

// switch it on in Settings › Appearance
await page.goto(url('#/settings/appearance')); await page.waitForTimeout(1800);
const card = page.locator('[data-card="test-pages"]');
check('Settings › Appearance has a Test pages card', await card.count() === 1);
await card.locator('input[type=checkbox]').check(); await page.waitForTimeout(800);
const saved = await page.evaluate(() => { const L = Object.values(window.__fakeGraph.state.lists).find((l) => l.displayName === 'PP Settings'); return (L.items || []).some((i) => /^test\.cosecInClient\./.test(i.fields.Key) && /true/.test(i.fields.Value)); });
check('… and it saves to your account', saved);

// on: a company gets Compliance › Co Sec, inside the client page
await page.goto(url(`#/clients/${keys.ltd}/aml`)); await page.waitForTimeout(2000);
check('on: Co Sec is in the client menu, under Compliance', /Compliance[\s\S]*AML[\s\S]*Engagement[\s\S]*Co Sec/.test(await menu()));
await page.locator('.cm-rail a', { hasText: /^Co Sec/ }).click(); await page.waitForTimeout(2500);
check('clicking it stays on the client page', page.url().includes(`#/clients/${keys.ltd}/cosec`));
check('… with the client menu still there, Co Sec picked', await page.locator('.cm-rail [aria-current="page"]', { hasText: 'Co Sec' }).count() === 1);
check('… and no separate navy Co Sec head', await page.locator('.cs-hero').count() === 0);
check('the company views are buttons along the top', await page.locator('.cs-tabs-light a').count() >= 5);
await page.screenshot({ path: `${base}/cosec-in-client.png` });
await page.locator('.cs-tabs-light a', { hasText: 'Officers' }).click(); await page.waitForTimeout(1500);
check('a view opens on the client page too', page.url().includes(`#/clients/${keys.ltd}/cosec/officers`) && await page.locator('.cm-rail').count() === 1);
await page.locator('.cs-tabs-light a', { hasText: 'Overview' }).click(); await page.waitForTimeout(1500);
const act = page.locator('.ov-action').first();
const actHref = await act.getAttribute('href');
check('the overview\'s Actions open on the client page', String(actHref).startsWith(`#/clients/${keys.ltd}/cosec/`), actHref);

// old links in the Co Sec section land on the client page
await page.goto(url(`#/cosec/company/${keys.ltd}/registers`)); await page.waitForTimeout(2500);
check('an old company link moves to the client page', page.url().includes(`#/clients/${keys.ltd}/cosec/registers`));
await page.goto(url('#/cosec/companies')); await page.waitForTimeout(1800);
check('the Co Sec section itself stays', page.url().includes('#/cosec/companies') && await page.locator('.cs-hero').count() === 1);

// people who aren't companies don't get it
if (keys.ind) { await page.goto(url(`#/clients/${keys.ind}`)); await page.waitForTimeout(1800); check('an individual has no Co Sec in the menu', !/Co Sec/.test(await menu())); }

// switch it off again: back as it was
await page.goto(url('#/settings/appearance')); await page.waitForTimeout(1500);
await page.locator('[data-card="test-pages"] input[type=checkbox]').uncheck(); await page.waitForTimeout(800);
await page.goto(url(`#/clients/${keys.ltd}/aml`)); await page.waitForTimeout(1800);
check('switched off: Co Sec leaves the client menu', !/Co Sec/.test(await menu()));
await page.goto(url(`#/cosec/company/${keys.ltd}`)); await page.waitForTimeout(1500);
check('… and company links open the Co Sec section again', page.url().includes(`#/cosec/company/${keys.ltd}`));
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n')); await b.close();
