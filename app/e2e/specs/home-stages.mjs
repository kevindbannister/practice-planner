// Home › Work by type: a count lists its first five jobs on hover; a type's name opens its stage strip; a stage lists its jobs on
// Deadlines. Your widgets: Stage progress (choose the types of work) and a stage card for a type, both removable and remembered.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 1000 });
const OUT = process.env.E2E_OUT || '/tmp';

// a client finished a form today and signed a letter yesterday, for From your clients
await page.goto(url('#/')); await page.waitForTimeout(2000);
const feedClient = await page.evaluate(() => {
  const list = (n) => window.__fakeGraph.state.lists.find((x) => x.displayName === n);
  const c = list('PP Clients').items.map((i) => i.fields).find((f) => f.Status !== 'Archived');
  const add = (n, f) => { const l = list(n); l.items.push({ id: String(l.nextItem++), fields: f }); };
  const now = new Date(); const y = new Date(now.getTime() - 86400000);
  add('PP Form Requests', { Key: 'FR-T1', ClientKey: c.Key, Title: 'Tax return questionnaire', Status: 'complete', CompletedOn: now.toISOString(), Created: now.toISOString() });
  const day = now.toISOString().slice(0, 10);
  list('PP Jobs').items.filter((i) => i.fields.Status !== 'Complete').slice(0, 2).forEach((i) => { i.fields.PlannedDate = day; });
  const tl = list('PP Tasks'); const t0 = tl.items.find((i) => i.fields.Status !== 'Done');
  if (t0) t0.fields.PlannedDate = day; else add('PP Tasks', { Key: 'TK-T1', Title: 'Call the bank', ClientKey: c.Key, Status: 'Open', PlannedDate: day, EstimateHours: 1 });
  add('PP Engagements', { Key: 'EN-T1', ClientKey: c.Key, Status: 'signed', SignedAt: y.toISOString(), Created: y.toISOString() });
  localStorage.setItem('pp.demo', JSON.stringify(window.__fakeGraph.state));
  return c.Title;
});
await page.reload(); await page.waitForTimeout(2500);
// Today is the first tab, in look 3 (every box built on the Jobs card)
check('Home opens on the Today tab', (await page.locator('.hn-tabs [aria-current=page]').innerText()).trim() === 'Today');
check('Today is in the job-card look', await page.locator('.hn.hn3').count() === 1 && await page.locator('.home-hero, .home-try').count() === 0);
check('Today shows the date as its title', /^[A-Z][a-z]+day \d+ [A-Z][a-z]+$/.test((await page.locator('.hn-title').innerText()).trim()));
check('figures are one strip of four', (await page.locator('.hn-strip .hn-fl').allInnerTexts()).map((x) => x.trim()).join('|') === 'Late|Due in 7 days|With clients|To log');
check('figures have a line under the title and pills', (await page.locator('.hn3 .hn-fs').first().innerText()).length > 0 && await page.locator('.hn3 .hn-strip .hn-pill').count() >= 4);
check('Today shows This week, Today, Needs a decision and From your clients', await page.locator('#hn-week-h').count() === 1 && await page.locator('#hn-today-h').count() === 1 && await page.locator('#hn-dec-h').count() === 1 && await page.locator('#hn-feed-h').count() === 1);
check('today\'s jobs use the Jobs card', await page.locator('.hn-cards .jb-card').count() >= 1);
check('a Jobs card shows the client and the type of work', (await page.locator('.hn-cards .jb-card .jb-jl').first().innerText().catch(() => '')).length > 0);
check('today\'s tasks use a card in the same style', await page.locator('.hn-cards .jb-card.jb-task').count() >= 1 && /^Task · /.test(await page.locator('.hn-cards .jb-task .jb-jl').first().innerText()));
check('a task card has no job menus on it', await page.locator('.hn-cards .jb-task select, .hn-cards .jb-task [aria-haspopup]').count() === 0);
const frame = (sel) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return [c.borderRadius, c.boxShadow].join('|'); });
check('every box shares the job card frame', await frame('.hn3 .hn-sec') === await frame('.hn3 .jb-card') && await frame('.hn3 .hn-fig') === await frame('.hn3 .jb-card'));
const feed = page.locator('section:has(#hn-feed-h)');
const feedText = await feed.innerText().catch(() => '');
check('it lists the form the client finished', feedText.includes(`${feedClient} finished Tax return questionnaire`), feedText.slice(0, 200));
check('and the letter they signed', feedText.includes('signed the engagement letter'));
check('newest first', feedText.indexOf('finished Tax return') < feedText.indexOf('signed the engagement letter'));
check('decisions are grouped by why', (await page.locator('.hn-grp th').allInnerTexts()).some((t) => /^late/i.test(t)));
check('the week is five days', await page.locator('.hn-day').count() === 5);
check('Work by type is not on the Today tab', await page.locator('#hw-h').count() === 0);
await page.screenshot({ path: `${OUT}/home-today.png`, fullPage: true });
for (const old of ['#/home/new', '#/home/new2', '#/home/new3']) {
  await page.goto(url(old)); await page.waitForTimeout(800);
  check(`the old test page ${old} opens Today`, await page.locator('.hn.hn3').count() === 1 && (await page.locator('.hn-tabs [aria-current=page]').innerText()).trim() === 'Today');
}
check('the Overview tab links to Overview', await page.locator('.hn-tabs a', { hasText: 'Overview' }).getAttribute('href') === '#/home/overview');
await page.locator('.hn-tabs a', { hasText: 'Overview' }).click(); await page.waitForTimeout(1500);
check('the Overview tab opens', /#\/home\/overview/.test(page.url()) && (await page.locator('.hn-tabs [aria-current=page]').innerText()).trim() === 'Overview');
check('Overview is in the same look', await page.locator('.hn.hn3.hn-ov').count() === 1 && await page.locator('.home-hero').count() === 0);
await page.locator('#hw-h').waitFor({ timeout: 10000 }).catch(() => {});
check('Work by type shows', await page.locator('#hw-h').count() === 1, String(await page.getByRole('heading', { name: 'Work by type' }).count()));
// a count with jobs behind it
const count = page.locator('.hw-grid2 a.hw-n').first();
check('there is a count to point at', await count.count() === 1);
await count.hover(); await page.waitForTimeout(300);
const pop = page.locator('.hw-pop');
const rows = await pop.locator('.hw-pop-row').count();
check('pointing at a count lists up to five jobs', rows >= 1 && rows <= 5, String(rows));
check('the list ends with a link to them all', await pop.locator('.hw-pop-more').count() === 1);
await page.mouse.move(5, 5); await page.waitForTimeout(200);
check('the list closes when the pointer leaves', await page.locator('.hw-pop').count() === 0);

// open a type with stages into its strip
const opener = page.locator('button.hw-open').first();
const name = (await opener.locator('.hw-type-name').innerText()).trim();
await opener.click(); await page.waitForTimeout(300);
check('the name opens the row', await opener.getAttribute('aria-expanded') === 'true');
const strip = page.locator('.hw-x');
check('the open row shows its stages or says why not', await strip.count() === 1 && ((await strip.locator('.hw-stage').count()) > 0 || /stages|open jobs/.test(await strip.innerText())), name);
await page.screenshot({ path: `${OUT}/home-stages-1.png`, fullPage: false });
// find a type with a strip, and follow a stage to Deadlines
let blk = page.locator('a.hw-blk').first();
for (let i = 0; i < 12 && await blk.count() === 0; i++) {
  const o = page.locator('button.hw-open').nth(i);
  if (await o.count() === 0) break;
  await o.click(); await page.waitForTimeout(200); blk = page.locator('a.hw-blk').first();
}
check('a stage block with jobs is there', await blk.count() === 1);
if (await blk.count()) {
  const n = Number((await blk.innerText()).trim());
  await blk.hover(); await page.waitForTimeout(250);
  check('pointing at a stage lists its clients', await page.locator('.hw-pop .hw-pop-row').count() === Math.min(5, n));
  await blk.click(); await page.waitForTimeout(1500);
  const bar = page.locator('.dl-from-home');
  const t = await bar.innerText().catch(() => '');
  check('the stage opens Deadlines with just its jobs', /at stage \d/.test(t), t.split('\n')[0]);
  const listed = await page.locator('.dl-from-home strong').innerText();
  const more = /(\d+) more with no deadline/.exec(t);
  check('the list matches the count on Home', Number(/^(\d+)/.exec(listed)[1]) + (more ? Number(more[1]) : 0) === n, `${listed} vs ${n}`);
  check('Back to Home returns to Overview', /home\/overview/.test(await page.locator('.dl-from-home a', { hasText: 'Back to Home' }).getAttribute('href')));
  await page.goto(url('#/home/overview')); await page.waitForTimeout(1500);
}

// the four tiles at the top, as in the mock-up
check('four figures at the top', (await page.locator('.hn-strip .hn-fl').allInnerTexts()).map((x) => x.trim()).join('|') === 'Late|Not planned|Not yet billed|Owed over 60 days', (await page.locator('.hn-strip .hn-fl').allInnerTexts()).join('|'));
check('owed over 60 days waits for a read of Xero', /Open Billing to read Xero|From Xero/.test(await page.locator('.hn-strip .hn-fig').nth(3).innerText()));
await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${OUT}/home-top.png`, fullPage: false });

// widgets
check('Work by type sits on the job card frame', await frame('.hn3 .hw-board') === await frame('.hn3 .hn-fig'));
check('no stage widgets to start with', await page.locator('.hw-wid, .hw-scard').count() === 0);
await page.getByRole('button', { name: 'Add a widget' }).click();
await page.getByRole('button', { name: 'Add Stage progress' }).click(); await page.waitForTimeout(200);
check('Stage progress is added', await page.locator('.hw-wid').count() === 1);
const prows = await page.locator('.hw-prow').count();
check('it starts with some types of work', prows >= 1 && prows <= 4, String(prows));
await page.locator('.hw-wid-top button', { hasText: 'Choose types of work' }).click();
const picks = page.locator('.hw-wid .hw-pick');
const first = picks.first(); const was = await first.getAttribute('aria-pressed');
await first.click(); await page.waitForTimeout(150);
check('choosing a type changes the bars', (await page.locator('.hw-prow').count()) === prows + (was === 'true' ? -1 : 1));
await page.getByRole('button', { name: 'Add a widget' }).click();
check('Stage progress shows as already added', /Already on the page/.test(await page.locator('.hw-wid-add').innerText()));
const cardPick = page.locator('.hw-wid-add .hw-pick').first();
const cardName = (await cardPick.innerText()).trim();
await cardPick.click(); await page.waitForTimeout(150);
check('a stage card is added', await page.locator('.hw-scard').count() === 1 && (await page.locator('.hw-scard h3').innerText()).trim() === cardName, cardName);
check('the card lists every stage, numbered', await page.locator('.hw-scard .hw-slist li').count() >= 1);
check('a carded type is no longer offered', !(await page.locator('.hw-wid-add .hw-pick').allInnerTexts()).map((x) => x.trim()).includes(cardName));
await page.getByRole('button', { name: 'Close the widget list' }).click();
check('the widget list closes', await page.locator('.hw-wid-add').count() === 0);
await page.locator('.hw-widgets').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/home-stages-2.png`, fullPage: false });
await page.reload(); await page.waitForTimeout(2500);
check('widgets are remembered', await page.locator('.hw-wid').count() === 1 && await page.locator('.hw-scard').count() === 1);
await page.getByRole('button', { name: `Remove the ${cardName} card` }).click();
await page.getByRole('button', { name: 'Remove Stage progress' }).click(); await page.waitForTimeout(150);
check('both can be removed', await page.locator('.hw-wid, .hw-scard').count() === 0);

// the other Home sections are widgets now: none until added, then each can be removed
check('Overview has no section widgets until added', await page.locator('.home-wid').count() === 0);
await page.getByRole('button', { name: 'Add a widget' }).click();
await page.getByRole('button', { name: 'Add This week' }).click();
await page.getByRole('button', { name: 'Add Today' }).click(); await page.waitForTimeout(200);
check('added sections show, in the page order', (await page.locator('.home-wid h2').allInnerTexts()).map((x) => x.trim()).join('|') === 'Today|This week', (await page.locator('.home-wid h2').allInnerTexts()).join('|'));
check('an added section is no longer offered', await page.getByRole('button', { name: 'Add Today' }).count() === 0);
await page.getByRole('button', { name: 'Close the widget list' }).click();
await page.locator('.home-wids').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/home-stages-3.png`, fullPage: false });
await page.reload(); await page.waitForTimeout(2500);
check('added sections are remembered', await page.locator('#today-h').count() === 1 && await page.locator('#week-h').count() === 1);
await page.getByRole('button', { name: 'Remove Today' }).click();
await page.getByRole('button', { name: 'Remove This week' }).click(); await page.waitForTimeout(150);
check('sections can be removed', await page.locator('.home-wid').count() === 0);

// on a phone
await page.goto(url('#/home')); await page.waitForTimeout(1500);
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400);
check('no sideways scroll on a phone', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await page.screenshot({ path: `${OUT}/home-phone.png`, fullPage: false });

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
