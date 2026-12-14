import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1280, height: 800 });

// the build carries its id and version.json is published beside it
await page.goto(url('#/jobs')); await page.waitForTimeout(2500);
const pub = await page.evaluate(async () => (await fetch('/version.json', { cache: 'no-store' })).json());
check('version.json is published', typeof pub.build === 'string' && pub.build.length > 0 && /^\d+\.\d+$/.test(pub.version), JSON.stringify(pub));
check('no notice when this is the published version', await page.locator('.upd').count() === 0);

// a newer build is published: the open tab offers to reload
await page.route('**/version.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '99.9', build: 'newer-build' }) }));
await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(800);
check('a newer version shows the notice', await page.locator('.upd').count() === 1 && /V99\.9/.test(await page.locator('.upd').innerText()), await page.locator('.upd').count() ? await page.locator('.upd').innerText() : 'none');
check('the notice is announced politely', await page.locator('.upd[role=status][aria-live=polite]').count() === 1);
await page.getByRole('button', { name: 'Later' }).click(); await page.waitForTimeout(200);
check('Later puts it away', await page.locator('.upd').count() === 0);
await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(800);
check('and it stays away for that version', await page.locator('.upd').count() === 0);
await page.route('**/version.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '100.0', build: 'even-newer' }) }));
await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(800);
check('but comes back for a later one', await page.locator('.upd').count() === 1 && /V100\.0/.test(await page.locator('.upd').innerText()));
const nav = page.waitForEvent('framenavigated');
await page.getByRole('button', { name: 'Reload' }).click(); await nav; await page.waitForTimeout(1500);
check('Reload loads the page again', /#\/jobs/.test(page.url()));
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
