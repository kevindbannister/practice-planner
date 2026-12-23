import { boot, url } from '../harness.mjs';
import { mkdirSync } from 'node:fs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 900 });
mkdirSync(`${base}/jobs`, { recursive: true });

await page.goto(url('#/jobs')); await page.waitForTimeout(2500);
check('list opens with the Jobs heading', await page.locator('.jb-head h1', { hasText: 'Jobs' }).count() === 1);
const views = await page.locator('.rail .rail-btns .rail-btn').allInnerTexts();
check('no separate Table view', !views.some((t) => t.trim() === 'Table'));
check('views in the secondary menu', ['List', 'Board', 'Workload'].every((v) => views.some((t) => t.trim() === v)) && !views.some((t) => t.trim() === 'Calendar'), views.join(', '));
check('filters sit in the secondary menu', await page.locator('.rail-extra .jb-ctl').count() === 1);
check('view buttons are slim rectangles', await page.evaluate(() => [...document.querySelectorAll('.rail-btn')].every((b) => { const r = b.getBoundingClientRect(); return r.height <= 34 && r.width > r.height * 2 && b.scrollWidth <= b.clientWidth; })));
check('current view button is lit', (await page.locator('.rail-btn[aria-current]').innerText()).trim() === 'List');
// search and one-tap filters first; Arrange folds away until it's wanted
const ctlOrder = await page.evaluate(() => [...document.querySelector('.rail-extra .jb-ctl').children].map((c) => c.classList.contains('jb-top') ? 'top' : (c.querySelector('.jb-fbtn')?.childNodes[1]?.textContent || c.textContent).trim()));
check('search and quick filters come first', ctlOrder[0] === 'top' && ctlOrder.slice(1, 3).join('|') === 'Saved views|Filters', ctlOrder.join('|'));
const qf = await page.locator('.rail-extra .jb-qf span').allInnerTexts();
{ const fit = await page.evaluate(() => [...document.querySelectorAll('.rail-extra .jb-qf span')].map((x) => [x.textContent, x.scrollWidth, x.clientWidth])); check('quick filter labels fit', fit.every(([, a, b]) => a <= b), JSON.stringify(fit)); }
check('quick filters with counts', qf.join('|') === 'My jobs|Overdue|This week|With client' || qf.join('|') === 'Overdue|This week|With client', qf.join('|'));
const fold = (name) => page.locator('.rail-extra .jb-fbtn', { hasText: name });
const arrBtn = page.locator('.rail-extra .jb-arrbtn');
const arrange = async () => { if (!(await page.locator('.rail-extra .jb-arrp').count())) { await arrBtn.click(); await page.waitForTimeout(200); } };
check('Arrange is an icon beside search, closed to start', await arrBtn.count() === 1 && await arrBtn.getAttribute('aria-expanded') === 'false' && await page.locator('.rail-extra .jb-arrp').count() === 0 && /Week due · Deadline/.test(await arrBtn.getAttribute('title')));
{ const r = await page.evaluate(() => { const a = document.querySelector('.rail-extra .jb-arrbtn').getBoundingClientRect(), b = document.querySelector('.rail-extra .jb-search').getBoundingClientRect(); return Math.abs(a.top - b.top) < 4 && a.left > b.left; }); check('the Arrange icon sits on the search row', r); }
// job types: a drop-down of tick boxes
{
  const tp = page.locator('.rail-extra .jb-tpbtn[aria-labelledby^="jb-types"]');
  check('job types are a drop-down box', await tp.count() === 1 && (await tp.innerText()).trim() === 'All job types' && await page.locator('.rail-extra .jb-fc').count() === 0);
  await tp.click(); await page.waitForTimeout(200);
  const boxes = page.locator('.rail-extra .jb-tpl input[type=checkbox]');
  const nBoxes = await boxes.count();
  const total = Number(await page.locator('.jb-stat b').first().innerText());
  await page.locator('.rail-extra .jb-tpl label').first().click(); await page.waitForTimeout(300);
  const picked = (await page.locator('.rail-extra .jb-tpl label').first().innerText()).trim();
  const after = Number(await page.locator('.jb-stat b').first().innerText());
  check('ticking a job type filters and names it', nBoxes > 1 && after < total && (await tp.innerText()).trim() === picked && await page.locator('.jb-tpl').count() === 1, `${picked}: ${total} -> ${after}`);
  await page.locator('.rail-extra .jb-tpl label').nth(1).click(); await page.waitForTimeout(200);
  check('two ticked reads as a count', /^2 job types$/.test((await tp.innerText()).trim()));
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('the drop-down closes with Escape', await page.locator('.jb-tpl').count() === 0);
  await page.locator('.rail-extra .jb-clear').click(); await page.waitForTimeout(300);
  check('Clear sets job types back to all', (await tp.innerText()).trim() === 'All job types' && Number(await page.locator('.jb-stat b').first().innerText()) === total);
}
check('no separate Columns button beside Export', await page.locator('.jb-actions .jb-colw').count() === 0 && await page.locator('.jb-actions button', { hasText: 'Columns' }).count() === 0);
check('no separate Due dropdown or internal-deadline switch', await page.locator('.rail-extra').getByLabel('Due', { exact: true }).count() === 0 && await page.locator('.rail-extra', { hasText: 'Ignore internal deadlines' }).count() === 0);
await arrange();
check('the Arrange panel opens under the search row', await arrBtn.getAttribute('aria-expanded') === 'true' && await page.locator('.rail-extra .jb-arrp').getByLabel('Group by').count() === 1);
check('Ignore on-hold jobs is in the Arrange panel', await page.locator('.rail-extra .jb-arrp').getByRole('switch', { name: 'Ignore on-hold jobs' }).count() === 1);
{
  const held = await page.locator('.jb-t tbody tr', { hasText: 'ON HOLD' }).count();
  const before = await page.locator('.jb-t tbody tr').count();
  await page.locator('.rail-extra .jb-arrp').getByRole('switch', { name: 'Ignore on-hold jobs' }).click(); await page.waitForTimeout(300);
  check('ignoring on-hold jobs leaves them out altogether', held > 0 && await page.locator('.jb-t tbody tr', { hasText: 'ON HOLD' }).count() === 0 && await page.locator('.jb-t tbody tr').count() === before - held && await page.locator('.jb-ac', { hasText: 'on-hold jobs' }).count() === 1, `${held} held of ${before}`);
  await page.locator('.rail-extra .jb-arrp').getByRole('switch', { name: 'Ignore on-hold jobs' }).click(); await page.waitForTimeout(300);
  check('and turning it off brings them back', await page.locator('.jb-t tbody tr').count() === before);
}
const sizes = await page.evaluate(() => ({ sel: document.querySelector('.rail-extra select').getBoundingClientRect().height, sw: document.querySelector('.rail-extra .jb-sw input').getBoundingClientRect().height }));
check('search box is compact', (await page.locator('.rail-extra .jb-search input').boundingBox()).height <= 32);
check('menu controls are compact', sizes.sel <= 32 && sizes.sw <= 18, JSON.stringify(sizes));
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
check('Escape closes the Arrange panel', await page.locator('.rail-extra .jb-arrp').count() === 0);
const rows = await page.locator('.jb-t tbody tr').count();
check('list shows jobs', rows > 0, String(rows));
check('list grouped by week', await page.locator('.jb-gh h3').count() > 0, (await page.locator('.jb-gh h3').allInnerTexts()).join(' / '));
const count = Number(await page.locator('.jb-stat b').first().innerText());
check('totals agree with the rows', count === rows, `${count} vs ${rows}`);
await page.screenshot({ path: `${base}/jobs/list.png` });

// the same job reads the same way on the board
const first = (await page.locator('.jb-t tbody th .jb-cn').first().innerText()).trim();
await page.locator('.rail a', { hasText: /^Board$/ }).click(); await page.waitForTimeout(1200);
check('board view', /#\/jobs\/board/.test(page.url()) && await page.locator('.jb-col').count() > 0);
check('board cards match the list', await page.locator('.jb-card .jb-cn').count() === rows);
check('first job is on the board', await page.locator('.jb-card .jb-cn', { hasText: first }).count() > 0, first);
check('board columns by job type', /Columns by job type/.test(await page.locator('.jb-arr').innerText()));
await page.screenshot({ path: `${base}/jobs/board.png` });

// grouping is per view; filters are shared
await arrange(); await page.locator('.rail-extra').getByLabel('Columns').selectOption('status'); await page.waitForTimeout(500);
check('board regroups by status', /Columns by status/.test(await page.locator('.jb-arr').innerText()));
check('the Arrange icon shows a dot once changed', await arrBtn.evaluate((b) => b.classList.contains('changed')));

// rows and sub-rows on the board
{
  const ex = page.locator('.rail-extra');
  check('Rows offers client and not the column grouping', (await ex.getByLabel('Rows').locator('option').allInnerTexts()).includes('Client') && !(await ex.getByLabel('Rows').locator('option').allInnerTexts()).includes('Status'));
  check('no Then by until rows are chosen', await ex.getByLabel('Then by').count() === 0);
  await ex.getByLabel('Rows').selectOption('client'); await page.waitForTimeout(500);
  const lanes = await page.locator('.bl-lanes > .bl-lane').count();
  check('board split into a row per client', lanes > 1 && /rows by client/.test(await page.locator('.jb-arr').innerText()), String(lanes));
  check('every card is still on the board once', await page.locator('.jb-card .jb-cn').count() === rows);
  check('each row shows the same columns', await page.evaluate(() => { const n = [...document.querySelectorAll('.bl-lane .jb-board')].map((b) => [...b.querySelectorAll('.jb-col h3')].map((h) => h.textContent).join('|')); return n.length > 1 && n.every((x) => x === n[0]); }));
  // hide empty columns: each row keeps only the columns it has jobs in
  const emptyBefore = await page.locator('.bl-lane .jb-col').evaluateAll((cs) => cs.filter((c) => !c.querySelector('.jb-card')).length);
  await arrange(); await ex.getByRole('switch', { name: 'Hide empty columns in each row' }).click(); await page.waitForTimeout(400);
  check('Hide empty columns drops the empty ones', emptyBefore > 0 && await page.locator('.bl-lane .jb-col').evaluateAll((cs) => cs.filter((c) => !c.querySelector('.jb-card')).length) === 0 && await page.locator('.jb-card .jb-cn').count() === rows, String(emptyBefore));
  await ex.getByRole('switch', { name: 'Hide empty columns in each row' }).click(); await page.waitForTimeout(300);
  await ex.getByLabel('Then by').selectOption('type'); await page.waitForTimeout(500);
  check('sub-rows by job type inside each client', await page.locator('.bl-sub').count() >= lanes && /then job type/.test(await page.locator('.jb-arr').innerText()));
  await page.screenshot({ path: `${base}/jobs/board-rows.png` });
  await page.locator('.bl-lanes > .bl-lane > summary').first().click(); await page.waitForTimeout(200);
  check('a row folds away', await page.locator('.bl-lanes > .bl-lane').first().evaluate((d) => !d.open));
  await arrange(); await ex.getByLabel('Rows').selectOption('none'); await page.waitForTimeout(400);
  check('No rows goes back to one board', await page.locator('.bl-lane').count() === 0 && await page.locator('.jb-board').count() === 1);
  check('Hide empty columns only offered with rows', await ex.getByRole('switch', { name: 'Hide empty columns in each row' }).count() === 0);
  // card size
  const tall = await page.locator('.jb-card').first().evaluate((c) => c.getBoundingClientRect().height);
  await ex.getByRole('button', { name: 'Compact', exact: true }).click(); await page.waitForTimeout(300);
  const short = await page.locator('.jb-card').first().evaluate((c) => c.getBoundingClientRect().height);
  check('compact cards are smaller and leave out the stage bar', short < tall && await page.locator('.jb-card.small').count() === rows && await page.locator('.jb-card .jb-stage').count() === 0, `${tall} -> ${short}`);
  await ex.getByRole('button', { name: 'Comfortable', exact: true }).click(); await page.waitForTimeout(300);
  check('comfortable brings the stage bar back', await page.locator('.jb-card.small').count() === 0 && await page.locator('.jb-card .jb-stage').count() > 0);
  // order: direction and a second order
  await ex.getByLabel('Columns').selectOption('none'); await page.waitForTimeout(300);
  await ex.getByLabel('Order by', { exact: true }).selectOption('client'); await page.waitForTimeout(300);
  const names = async () => (await page.locator('.jb-card .jb-cn').allInnerTexts()).map((t) => t.trim());
  const az = await names();
  await ex.getByRole('button', { name: /Direction: A to Z/ }).click(); await page.waitForTimeout(300);
  const za = await names();
  check('reversing the order runs Z to A', az.length > 2 && az[0].localeCompare(az[az.length - 1]) <= 0 && za[0].localeCompare(za[za.length - 1]) >= 0 && /client, z to a/.test(await page.locator('.jb-arr').innerText()), `${az[0]} … / ${za[0]} …`);
  check('Then order by leaves out the first order', !(await ex.getByLabel('Then order by').locator('option').allInnerTexts()).includes('Client'));
  await ex.getByLabel('Then order by').selectOption('deadline'); await page.waitForTimeout(300);
  check('a second order is described', /then deadline/.test(await page.locator('.jb-arr').innerText()), await page.locator('.jb-arr').innerText());
  await ex.getByRole('button', { name: /Direction: Z to A/ }).click(); await ex.getByLabel('Then order by').selectOption(''); await ex.getByLabel('Order by', { exact: true }).selectOption('deadline'); await ex.getByLabel('Columns').selectOption('status'); await page.waitForTimeout(300);
}
await page.keyboard.press('Escape');
await page.locator('.rail-extra').getByLabel('Search').fill(first.slice(0, 6)); await page.waitForTimeout(500);
const found = await page.locator('.jb-card').count();
check('search filters and shows a chip', found > 0 && found <= rows && await page.locator('.jb-ac', { hasText: 'Search' }).count() === 1, String(found));
await page.locator('.jb-ac button').first().click(); await page.waitForTimeout(400);
check('removing the chip clears the search', await page.locator('.jb-card').count() === rows && await page.locator('.rail-extra').getByLabel('Search').inputValue() === '');
{
  const ex = page.locator('.rail-extra');
  const picks = await ex.locator('.jb-pick').evaluateAll((bs) => bs.map((b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()));
  check('Xmas and 31 January quick picks with icons', await ex.locator('.jb-pick svg').count() === 2 && picks.join('|') === 'Xmas|31 Jan', picks.join('|'));
  check('both quick-pick icons are the same size', await page.evaluate(() => { const r = [...document.querySelectorAll('.rail-extra .jb-pick svg')].map((x) => x.getBoundingClientRect()); return r.length === 2 && r.every((b) => b.width === 15 && b.height === 15); }));
check('quick picks fit without clipping', await page.evaluate(() => { const m = document.querySelector('.rail-extra .jb-picks').getBoundingClientRect(); return [...document.querySelectorAll('.rail-extra .jb-pick')].every((b) => { const r = b.getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && r.right <= m.right + 0.5; }); }));
  await ex.getByRole('button', { name: 'Due by Xmas' }).click(); await page.waitForTimeout(300);
  const xmas = await page.locator('.jb-card').count();
  check('Xmas shows jobs due by 31 Dec', /due by Xmas \(31 Dec/.test(await page.locator('.jb-sub').innerText()) && xmas <= rows && await page.locator('.jb-ac', { hasText: 'Due by' }).count() === 1, `${xmas} of ${rows}`);
  check('picking a date swaps days ahead for a date box', await ex.getByLabel('Due by', { exact: true }).count() === 1 && await ex.getByLabel('Days ahead', { exact: true }).count() === 0 && await ex.getByRole('button', { name: 'By a date' }).getAttribute('aria-pressed') === 'true');
  await ex.getByRole('button', { name: 'Due by 31 January' }).click(); await page.waitForTimeout(300);
  const jan = await page.locator('.jb-card').count();
  await ex.getByRole('button', { name: 'Due by Xmas' }).click(); await page.waitForTimeout(300);
  const back = await page.locator('.jb-card').count();
  await page.reload(); await page.waitForTimeout(2500);
  const fresh = await page.locator('.jb-card').count();
  check('switching 31 Jan to Xmas recalculates the list', jan >= xmas && back === xmas && fresh === xmas, `xmas ${xmas}, jan ${jan}, back ${back}, fresh ${fresh}`);
  await ex.getByLabel('Due by', { exact: true }).fill('2099-01-01'); await page.waitForTimeout(300);
  check('a typed due date is used', /due by 1 Jan 2099/.test(await page.locator('.jb-sub').innerText()) && await ex.locator('.jb-pick[aria-pressed="true"]').count() === 0);
  await ex.getByRole('button', { name: 'Days ahead' }).click(); await page.waitForTimeout(300);
  check('back to days ahead restores the list', await page.locator('.jb-card').count() === rows && /next \d+ days/.test(await page.locator('.jb-sub').innerText()));
}

// one-tap filters: the count says what you'll get, and pressing it shows that many
{
  const od = page.locator('.rail-extra .jb-qf', { hasText: 'Overdue' });
  const n = Number(await od.locator('b').innerText());
  await od.click(); await page.waitForTimeout(400);
  check('Overdue quick filter shows its count', await od.getAttribute('aria-pressed') === 'true' && await page.locator('.jb-card').count() === n && await page.locator('.jb-ac', { hasText: 'Due' }).count() === 1, String(n));
  check('Filters heading counts it and offers Clear', /1 on/.test(await fold('Filters').innerText()) && await page.locator('.rail-extra .jb-clear').count() === 1);
  await page.locator('.rail-extra .jb-clear').click(); await page.waitForTimeout(400);
  check('Clear in the heading resets the filters', await page.locator('.jb-card').count() === rows && await od.getAttribute('aria-pressed') === 'false');
  await arrange();
  const shows = page.locator('.rail-extra .jb-arrp .vx-show');
  check('what shows is in the Arrange panel', await shows.locator('input').count() === 5 && /Show/.test(await shows.locator('legend').innerText()));
  const recs = await page.locator('.jb-card .jb-rec').count();
  await shows.locator('label', { hasText: 'Records' }).click(); await page.waitForTimeout(300);
  check('unticking Records hides them on the cards', recs > 0 && await page.locator('.jb-card .jb-rec').count() === 0 && !(await shows.locator('input').nth(1).isChecked()), String(recs));
  await shows.locator('label', { hasText: 'Records' }).click(); await page.waitForTimeout(300);
  check('and ticking it brings them back', await page.locator('.jb-card .jb-rec').count() === recs);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
}

// a click anywhere on a card opens the job; the card's own buttons don't
{
  const card = page.locator('.jb-card').first();
  const box = await card.boundingBox();
  await page.mouse.click(box.x + box.width - 14, box.y + box.height - 8); await page.waitForTimeout(1200);
  check('clicking a blank part of a card opens the job', await page.locator('.drawer, [role=dialog]').count() > 0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  await card.locator('.jb-more').click(); await page.waitForTimeout(300);
  check("the card's own menu button opens its menu, not the job", await page.locator('.jb-qm').count() === 1 && await page.locator('.drawer, [role=dialog]').count() === 0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
}

// actions menu and status button
await page.locator('.jb-card .jb-more').first().click(); await page.waitForTimeout(300);
const items = await page.locator('.jb-qm [role=menuitem]').allInnerTexts();
check('actions menu', items.some((t) => /Open job/.test(t)) && items.some((t) => /urgent/i.test(t)), items.join(' | '));
await page.screenshot({ path: `${base}/jobs/actions.png` });
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
check('escape closes it', await page.locator('.jb-qm').count() === 0);
// the status button lists the job's stages; choosing one moves the job there
{
  const cards = page.locator('.jb-card');
  const n = await cards.count();
  let card = null, at = 0, of = 0;
  for (let i = 0; i < n && !card; i++) {
    const c = cards.nth(i);
    if (await c.locator('.jb-st.st-hold, .jb-st.st-client, .jb-st.st-finalise').count()) continue;
    const m = /(\d+)\/(\d+)/.exec(await c.locator('.jb-stage-t .muted').innerText());
    if (m && Number(m[1]) < Number(m[2]) - 1) { card = c; at = Number(m[1]); of = Number(m[2]); }
  }
  check('found a job part-way through its stages', !!card);
  const labels = await page.locator('.jb-card').evaluateAll((cs) => cs.map((c) => [c.querySelector('.jb-st')?.className || '', (c.querySelector('.jb-st')?.textContent || '').trim(), (c.querySelector('.jb-stage-t span')?.textContent || '').trim()]));
  check('status buttons read Not started, or the stage the job is on', labels.every(([cls, txt, stage]) => /st-start/.test(cls) ? txt === 'Not started' : /st-hold/.test(cls) ? txt === 'On hold' : /st-done/.test(cls) ? txt === 'Complete' : txt === stage), JSON.stringify(labels.slice(0, 4)));
  const client = (await card.locator('.jb-cn').innerText()).trim();
  const type = (await card.locator('.jb-jl').innerText()).trim();
  await card.locator('.jb-st').click(); await page.waitForTimeout(200);
  const items = page.locator('.jb-stm .jb-sti');
  check('status opens a menu of the stages', await items.count() === of && await page.locator('.jb-stm .jb-sti[aria-current=step]').count() === 1 && await page.locator('.jb-stm .jb-sti.past').count() === at - 1, `${await items.count()} of ${of}`);
  check('stage markers are neat circles', await page.evaluate(() => [...document.querySelectorAll('.jb-stm .jb-stn')].every((x) => { const r = x.getBoundingClientRect(); return Math.round(r.width) === 20 && Math.round(r.height) === 20; })));
  check('the menu offers to complete the job', await page.locator('.jb-stm [role=menuitem]', { hasText: 'Complete the job' }).count() === 1);
  const next = items.nth(at);
  const nextName = (await next.locator('span:not(.jb-stn)').first().innerText()).split('\n')[0].trim();
  await next.click(); await page.waitForTimeout(1200);
  const moved = page.locator('.jb-card', { hasText: client }).filter({ hasText: type.split(' · ')[0] }).filter({ hasText: nextName });
  check('choosing a stage updates the job without opening it', await page.locator('.drawer, [role=dialog]').count() === 0 && await page.locator('.jb-stm').count() === 0 && await moved.count() > 0 && /(\d+)\//.exec(await moved.first().locator('.jb-stage-t .muted').innerText())[1] === String(at + 1), `${client}: ${nextName}`);
  check('the button then shows the stage the job is on', (await moved.first().locator('.jb-st').innerText()).trim() === nextName || await moved.first().locator('.jb-st.st-hold, .jb-st.st-client, .jb-st.st-finalise').count() > 0, (await moved.first().locator('.jb-st').innerText()).trim());
  await page.locator('.jb-card .jb-st').first().click(); await page.waitForTimeout(200);
  await page.locator('.jb-stm [role=menuitem]', { hasText: /Complete the job|Open job/ }).click(); await page.waitForTimeout(1200);
  check('Complete the job opens the job panel', await page.locator('.drawer, [role=dialog]').count() > 0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
}

// urgent toggle saves
await page.goto(url('#/jobs/table')); await page.waitForTimeout(1500);
await arrange();
check('an old Table link opens the list with compact rows', /#\/jobs$/.test(page.url()) && await page.locator('.rail-extra').getByRole('switch', { name: 'Compact rows, every column' }).isChecked() && await page.locator('.jb-tt').count() > 0, page.url());
check('compact rows show every job', await page.locator('.jb-tt tbody tr').count() === rows && /Compact rows/.test(await page.locator('.jb-arr').innerText()));
const urgentBefore = await page.locator('.jb-tt .jb-urgent').count();
await page.locator('.jb-tt .jb-more').first().click(); await page.waitForTimeout(200);
await page.locator('.jb-qm [role=menuitem]', { hasText: /urgent/i }).click(); await page.waitForTimeout(1200);
check('marking urgent saves and shows', Math.abs(await page.locator('.jb-tt .jb-urgent').count() - urgentBefore) === 1, `${urgentBefore} -> ${await page.locator('.jb-tt .jb-urgent').count()}`);
await page.screenshot({ path: `${base}/jobs/table.png` });
await arrange(); await page.locator('.rail-extra').getByRole('switch', { name: 'Compact rows, every column' }).click(); await page.waitForTimeout(400);
check('switching compact off goes back to the comfortable list', await page.locator('.jb-tt').count() === 0 && await page.locator('.jb-t tbody tr').count() === rows);

await page.goto(url('#/jobs/calendar')); await page.waitForTimeout(1500);
check('an old Jobs calendar link opens Plan › Month', /#\/plan\/month/.test(page.url()), page.url());

await page.goto(url('#/jobs/workload')); await page.waitForTimeout(1500);
check('workload grid', await page.locator('.jb-wl thead th').count() === 8, String(await page.locator('.jb-wl thead th').count()));
await arrange(); check('Ignore on-hold jobs is there on Workload too', await page.locator('.rail-extra .jb-arrp').getByRole('switch', { name: 'Ignore on-hold jobs' }).count() === 1); await page.keyboard.press('Escape');
await page.screenshot({ path: `${base}/jobs/workload.png` });

// save a view and use it
await page.goto(url('#/jobs/board')); await page.waitForTimeout(1200);
await page.locator('.rail-extra .jb-qf', { hasText: 'This week' }).click(); await page.waitForTimeout(300);
check('save is a + beside the Saved views heading', await page.locator('.jb-sec-row .jb-add').count() === 1 && await page.locator('.jb-sec > .btn', { hasText: 'Save this view' }).count() === 0);
await page.getByRole('button', { name: 'Save this view' }).click();
await page.getByLabel('Name for this view').fill('Urgent board'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(1200);
check('saved view listed and lit', await page.locator('.jb-saved button.on', { hasText: 'Urgent board' }).count() === 1);
await page.locator('.rail-extra .jb-qf', { hasText: 'This week' }).click(); await page.waitForTimeout(300);
await page.goto(url('#/jobs')); await page.waitForTimeout(1200);
await page.locator('.jb-saved button', { hasText: 'Urgent board' }).click(); await page.waitForTimeout(1200);
check('saved view returns to the board with its filter', /#\/jobs\/board/.test(page.url()) && await page.locator('.rail-extra .jb-qf', { hasText: 'This week' }).getAttribute('aria-pressed') === 'true');
// pin it to the menu, make the page open with it, and copy a link to it
{
  const ex = page.locator('.rail-extra');
  check('no pinned views to start', await ex.locator('.vx-pins').count() === 0);
  await ex.getByRole('button', { name: 'Pin Urgent board to the menu' }).click(); await page.waitForTimeout(800);
  check('pinning puts it at the top of the menu', await ex.locator('.vx-pin', { hasText: 'Urgent board' }).count() === 1);
  await ex.getByRole('button', { name: 'Open the page with Urgent board' }).click(); await page.waitForTimeout(800);
  check('it is marked as the opening view', await ex.getByRole('button', { name: 'Stop opening with Urgent board' }).getAttribute('aria-pressed') === 'true');
  await page.locator('.rail-extra .jb-qf', { hasText: 'This week' }).click(); await page.waitForTimeout(300);
  await page.goto(url('#/jobs')); await page.waitForTimeout(1200);
  check('moving around in the same visit is not undone', /#\/jobs$/.test(page.url()));
  await page.evaluate(() => sessionStorage.removeItem('pp.jobs.opened')); await page.goto(url('#/jobs/workload')); await page.reload(); await page.waitForTimeout(2500);
  check('a new visit opens with the default view', /#\/jobs\/board/.test(page.url()) && await page.locator('.rail-extra .jb-qf', { hasText: 'This week' }).getAttribute('aria-pressed') === 'true', page.url());
  await ex.locator('.vx-pin', { hasText: 'Urgent board' }).click(); await page.waitForTimeout(300);
  await arrange(); await ex.getByLabel('Order by', { exact: true }).selectOption('client'); await page.waitForTimeout(300);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await ex.getByRole('button', { name: 'Copy link to this view' }).click(); await page.waitForTimeout(300);
  const link = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check('the link carries the view', await ex.locator('.vx-link', { hasText: 'Link copied' }).count() === 1 && /#\/jobs\/board\?view=[A-Za-z0-9_-]+$/.test(link), link.slice(0, 80));
  await ex.getByLabel('Order by', { exact: true }).selectOption('deadline'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  if (link) {
    await page.goto(link); await page.waitForTimeout(1500);
    check('opening the link shows that arrangement and tidies the address', /#\/jobs\/board$/.test(page.url()) && /ordered by client/.test(await page.locator('.jb-arr').innerText()), page.url());
  }
  await ex.getByRole('button', { name: 'Stop opening with Urgent board' }).click(); await page.waitForTimeout(600);
  await ex.getByRole('button', { name: 'Unpin Urgent board from the menu' }).click(); await page.waitForTimeout(600);
  check('unpinning takes it off the top', await ex.locator('.vx-pins').count() === 0);
}

// export
if (await page.locator('.rail-extra .jb-clear').count()) { await page.locator('.rail-extra .jb-clear').click(); await page.waitForTimeout(400); }
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
check('export downloads a CSV', /^Jobs .*\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());
await page.locator('.jb-ready button', { hasText: 'Waiting on clients' }).click(); await page.waitForTimeout(1200);
check('a ready-made view applies', /#\/jobs\/board/.test(page.url()) && await page.locator('.rail-extra .jb-qf', { hasText: 'With client' }).getAttribute('aria-pressed') === 'true' && await page.locator('.jb-ready button.on', { hasText: 'Waiting on clients' }).count() === 1);

// menu folded away / phone: the controls fold out on the page
await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url('#/jobs')); await page.waitForTimeout(1500);
check('phone: controls fold out on the page', await page.locator('details.jb-fold').count() === 1);
check('phone: no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: `${base}/jobs/phone.png`, fullPage: true });
// the test view (#/jobs/new): the List in Home's look, with every box on the job card
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(url('#/jobs')); await page.waitForTimeout(800);
await page.evaluate(() => Object.keys(localStorage).filter((k) => /jobs/i.test(k) && k !== 'pp.demo').forEach((k) => localStorage.removeItem(k)));
await page.reload(); await page.waitForTimeout(2000);
check('the List links to the new look', await page.locator('a.jb-try').getAttribute('href') === '#/jobs/new');
await page.locator('a.jb-try').click(); await page.waitForTimeout(1500);
check('the new look opens', await page.locator('.jb-page.jb-look3 .jb-hn').count() === 1 && await page.locator('.jb-head').count() === 0);
check('it has four figures', (await page.locator('.jb-hn .hn-fl').allInnerTexts()).length === 4);
check('the jobs are still listed', await page.locator('.jb-look3 .jb-t tbody tr').count() >= 1);
const jframe = (sel) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return [c.borderRadius, c.boxShadow].join('|'); });
check('each group sits on the job card box', await jframe('.jb-look3 .jb-lgroup') === await jframe('.jb-look3 .hn-fig'));
const bar = await page.locator('.jb-look3 .jb-bar').first().evaluate((e) => { const c = getComputedStyle(e), i = getComputedStyle(e.firstElementChild); return [c.height, c.borderRadius, i.backgroundColor].join('|'); });
const blue = await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--blue)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
check('stages are the job card bar: 6px, rounded, blue', bar === `6px|3px|${blue}`, bar);
check('the List tab goes back', await page.locator('.jb-hn .hn-tabs a', { hasText: 'List' }).getAttribute('href') === '#/jobs');
await page.screenshot({ path: `${base}/jobs/new-look.png` });

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
