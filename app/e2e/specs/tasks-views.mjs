import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });
const stat = async (i = 0) => Number(await page.locator('.jb-stat b').nth(i).innerText());
const ex = page.locator('.rail-extra');

await page.goto(url('#/plan/tasks')); await page.waitForTimeout(2500);
check('Tasks opens with its heading and totals', await page.locator('.jb-head h1', { hasText: 'Tasks' }).count() === 1 && await page.locator('.jb-stat').count() === 5);
const btns = (await page.locator('.rail .rail-btn').allInnerTexts()).map((t) => t.trim());
check('views are buttons in the menu', btns.join('|') === 'List|Board|Timeline|Mind map', btns.join('|'));
check('view buttons are slim rectangles that fit', await page.evaluate(() => [...document.querySelectorAll('.rail-btn')].every((b) => { const r = b.getBoundingClientRect(); const s = b.querySelector('span'); return r.height <= 34 && s.scrollWidth <= s.clientWidth; })));
check('the List button is lit', (await page.locator('.rail-btn[aria-current]').innerText()).trim() === 'List');
const links = (await page.locator('.rail .rail-link').allInnerTexts()).map((t) => t.trim());
check('Projects and Done stay as pages under the views; Notes has moved to Reports', ['Projects', 'Done'].every((l) => links.includes(l)) && !links.includes('Notes'), links.join('|'));
check('search, quick filters, saved views and filters sit in the menu', await ex.getByLabel('Search').count() === 1 && await ex.locator('.jb-qf').count() >= 3 && await ex.locator('.jb-fbtn', { hasText: 'Saved views' }).count() === 1 && await ex.locator('.jb-fbtn', { hasText: 'Filters' }).count() === 1);
check('quick filter labels fit', await page.evaluate(() => [...document.querySelectorAll('.rail-extra .jb-qf span')].every((x) => x.scrollWidth <= x.clientWidth)));

// add a task through New task: pick the client, type it, press Enter
const before = await stat();
await page.locator('.jb-actions').getByRole('button', { name: 'New task' }).click();
const pickClient = page.getByRole('combobox', { name: 'Client for the new task' });
await pickClient.click(); await page.waitForTimeout(250);
const clientName = (await page.locator('.who-opt').first().innerText()).trim();
await page.locator('.who-opt').first().click(); await page.waitForTimeout(300);
await page.locator('.tk-new input[aria-label="New task title"]').first().fill('Ask for the bank letter'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
check('New task adds a task for the chosen client', await stat() === before + 1 && await page.locator('.tk-group', { hasText: clientName }).filter({ hasText: 'Ask for the bank letter' }).count() === 1, `${before} -> ${await stat()}`);
await page.getByRole('button', { name: 'Done', exact: true }).click();

// quick filters say how many they give
{
  const od = ex.locator('.jb-qf', { hasText: 'Overdue' });
  const n = Number(await od.locator('b').innerText());
  await od.click(); await page.waitForTimeout(400);
  check('Overdue quick filter shows its count', await od.getAttribute('aria-pressed') === 'true' && await stat() === n && await page.locator('.jb-ac', { hasText: 'Showing' }).count() === 1, `${n} vs ${await stat()}`);
  check('Filters heading counts it and offers Clear', /1 on/.test(await ex.locator('.jb-fbtn', { hasText: 'Filters' }).innerText()));
  await ex.locator('.jb-clear').click(); await page.waitForTimeout(300);
  check('Clear resets it', await od.getAttribute('aria-pressed') === 'false' && await stat() === before + 1);
}
await ex.getByLabel('Search').fill('bank letter'); await page.waitForTimeout(400);
check('search narrows the list and shows a chip', await stat() === 1 && await page.locator('.jb-ac', { hasText: 'Search' }).count() === 1);
await page.locator('.jb-ac button').first().click(); await page.waitForTimeout(300);
check('removing the chip clears the search', await stat() === before + 1 && await ex.getByLabel('Search').inputValue() === '');

// arrange behind the icon
await ex.locator('.jb-arrbtn').click(); await page.waitForTimeout(200);
check('Arrange opens under the search row', await ex.locator('.jb-arrp').getByLabel('Group by').count() === 1 && await ex.locator('.jb-arrp').getByRole('switch', { name: 'Include jobs ready to start' }).count() === 1);
await ex.locator('.jb-arrp').getByLabel('Group by').selectOption('status'); await page.waitForTimeout(300);
check('grouping by status changes the list', /Grouped by status/.test(await page.locator('.jb-arr').innerText()) && await ex.locator('.jb-arrbtn.changed').count() === 1);
const tasksOnly = await stat();
check('tasks only by default', await page.locator('.tk-jobrow').count() === 0, String(tasksOnly));
await ex.locator('.jb-arrp').getByRole('switch', { name: 'Include jobs ready to start' }).click(); await page.waitForTimeout(300);
check('including jobs adds the jobs ready to start', await stat() > tasksOnly && await page.locator('.tk-jobrow').count() > 0, `${tasksOnly} -> ${await stat()}`);
await ex.locator('.jb-arrp').getByRole('switch', { name: 'Include jobs ready to start' }).click(); await page.waitForTimeout(300);
check('turning jobs off again leaves just the tasks', await stat() === tasksOnly && await page.locator('.tk-jobrow').count() === 0);
// a few more tasks for the order and subtask checks: two main tasks for the same client, one with two subtasks
{
  const ck = await page.evaluate((n) => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Clients').items.find((i) => i.fields.Title === n)?.fields.Key, clientName);
  await page.evaluate((ck) => {
    const g = window.__fakeGraph; const l = g.state.lists.find((x) => x.displayName === 'PP Tasks');
    const add = (Key, Title, extra = {}) => l.items.push({ id: String(l.nextItem++), fields: { Key, Title, ClientKey: ck, Status: 'Open', Area: 'client', OwnerType: 'user', Created: new Date().toISOString(), Modified: new Date().toISOString(), ...extra } });
    add('e2e-p1', 'Book the year-end meeting', { DueDate: '2099-03-01' });
    add('e2e-p2', 'Chase the payroll figures', { DueDate: '2099-02-01', Priority: 'high' });
    add('e2e-c1', 'Zoom call agenda', { ParentTaskKey: 'e2e-p1' });
    add('e2e-c2', 'Room booking', { ParentTaskKey: 'e2e-p1' });
    localStorage.setItem('pp.demo', JSON.stringify(g.state));
  }, ck);
  await page.reload(); await page.waitForTimeout(2500);
  await ex.locator('.jb-arrbtn').click(); await page.waitForTimeout(200);
}
// order inside each group: by name, either way, with a second order
{
  const titles = () => page.locator('.tk-group').first().evaluate((g) => [...g.querySelectorAll('select[aria-label^="Priority of "]')].map((x) => x.getAttribute('aria-label').slice(12)));
  await ex.getByLabel('Order by', { exact: true }).selectOption('title'); await page.waitForTimeout(300);
  const az = await titles();
  const sorted = (l, dir) => l.every((t, i) => !i || dir * l[i - 1].localeCompare(t, undefined, { sensitivity: 'base', numeric: true }) <= 0);
  await ex.getByRole('button', { name: /Direction: A to Z/ }).click(); await page.waitForTimeout(300);
  const za = await titles();
  check('ordering by name, then reversing it', az.length > 1 && sorted(az, 1) && sorted(za, -1) && /ordered by name, z to a/.test(await page.locator('.jb-arr').innerText()), `${az.slice(0, 3).join(', ')} / ${za.slice(0, 3).join(', ')}`);
  check('Then order by leaves out the first order', !(await ex.getByLabel('Then order by').locator('option').allInnerTexts()).includes('Name'));
  await ex.getByLabel('Then order by').selectOption('priority'); await page.waitForTimeout(300);
  check('a second order is described', /then priority/.test(await page.locator('.jb-arr').innerText()));
  await ex.getByRole('button', { name: /Direction: Z to A/ }).click(); await ex.getByLabel('Then order by').selectOption(''); await ex.getByLabel('Order by', { exact: true }).selectOption('due'); await page.waitForTimeout(300);
  check('back to the usual order says nothing extra', !/ordered by/.test(await page.locator('.jb-arr').innerText()));
}
// subtasks: under their parent, as their own items, or hidden
{
  await ex.locator('.jb-arrp').getByLabel('Group by').selectOption('none'); await page.waitForTimeout(300);
  const all = await stat();
  await ex.getByLabel('Subtasks').selectOption('hidden'); await page.waitForTimeout(300);
  const top = await stat();
  check('hiding subtasks leaves just the main tasks', top < all && /subtasks hidden/.test(await page.locator('.jb-arr').innerText()), `${all} -> ${top}`);
  await ex.getByLabel('Subtasks').selectOption('flat'); await page.waitForTimeout(300);
  check('as their own items, every task is listed', await stat() === all && await page.locator('.tk-list li').count() >= all);
  await ex.getByLabel('Subtasks').selectOption('nested'); await ex.locator('.jb-arrp').getByLabel('Group by').selectOption('status'); await page.waitForTimeout(300);
}
await ex.locator('.jb-arrp').getByRole('switch', { name: 'Compact rows, every column' }).click(); await page.waitForTimeout(300);
check('compact rows show the sortable table', await page.locator('.tv-table').count() === 1);
await ex.locator('.jb-arrp').getByRole('switch', { name: 'Compact rows, every column' }).click(); await page.keyboard.press('Escape'); await page.waitForTimeout(300);

// the other views
await page.locator('.rail a.rail-btn', { hasText: 'Board' }).click(); await page.waitForTimeout(1000);
check('board view', /#\/plan\/tasks\/board/.test(page.url()) && await page.locator('.tv-board').count() === 1 && (await page.locator('.rail-btn[aria-current]').innerText()).trim() === 'Board');
await ex.locator('.jb-arrbtn').click(); await page.waitForTimeout(200);
check('board Rows has no Status (that is the columns)', !(await ex.getByLabel('Rows').locator('option').allInnerTexts()).includes('Status'));
const cards = await page.locator('.tv-card').count();
await ex.getByLabel('Rows').selectOption('client'); await page.waitForTimeout(500);
check('task board split into a row per client', await page.locator('.bl-lanes > .bl-lane').count() >= 1 && await page.locator('.bl-lane .tv-board').count() >= 1 && /rows by client/.test(await page.locator('.jb-arr').innerText()));
check('every task card is still there once', await page.locator('.tv-card').count() === cards, `${cards} -> ${await page.locator('.tv-card').count()}`);
await ex.getByLabel('Then by').selectOption('priority'); await page.waitForTimeout(500);
check('sub-rows by priority', await page.locator('.bl-sub').count() >= 1 && /then priority/.test(await page.locator('.jb-arr').innerText()));
await page.screenshot({ path: `${process.env.E2E_OUT || '.'}/tasks-board-rows.png` });
await ex.getByLabel('Rows').selectOption('none'); await page.waitForTimeout(300);
check('No rows goes back to one board', await page.locator('.bl-lane').count() === 0 && await page.locator('.tv-board').count() === 1);
{
  const empties = await page.locator('.tv-col .tv-empty').count();
  await ex.getByRole('switch', { name: 'Hide empty columns' }).click(); await page.waitForTimeout(300);
  check('Hide empty columns leaves out the empty ones', await page.locator('.tv-col .tv-empty').count() === 0 && await page.locator('.tv-col').count() === 5 - empties && await page.locator('.tv-card').count() === cards, `${empties} empty`);
  await ex.getByRole('switch', { name: 'Hide empty columns' }).click();
  const tall = await page.locator('.tv-card').first().evaluate((c) => c.getBoundingClientRect().height);
  await ex.getByRole('button', { name: 'Compact', exact: true }).click(); await page.waitForTimeout(300);
  const short = await page.locator('.tv-card').first().evaluate((c) => c.getBoundingClientRect().height);
  check('compact task cards are smaller', await page.locator('.tv-board.small').count() === 1 && short < tall, `${tall} -> ${short}`);
  await ex.getByRole('button', { name: 'Comfortable', exact: true }).click(); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
}
await page.goto(url('#/plan/tasks/calendar')); await page.waitForTimeout(1200);
check('an old Tasks calendar link opens Plan › Month', /#\/plan\/month/.test(page.url()), page.url());
await page.goto(url('#/plan/tasks/timeline')); await page.waitForTimeout(1200);
check('timeline view', await page.locator('.jb-arr', { hasText: 'start to its due date' }).count() === 1);
await page.goto(url('#/plan/tasks/map')); await page.waitForTimeout(1200);
check('mind map view', (await page.locator('.rail-btn[aria-current]').innerText()).trim() === 'Mind map' && await page.locator('.rail-extra').getByLabel('Search').count() === 1);
await page.goto(url('#/plan/tasks/table')); await page.waitForTimeout(1500);
check('an old Table link opens the list with compact rows', /#\/plan\/tasks$/.test(page.url()) && await page.locator('.tv-table').count() === 1, page.url());
await ex.locator('.jb-arrbtn').click(); await ex.locator('.jb-arrp').getByRole('switch', { name: 'Compact rows, every column' }).click(); await page.keyboard.press('Escape'); await page.waitForTimeout(300);

// saved and ready-made views
await ex.locator('.jb-qf', { hasText: 'Overdue' }).click(); await page.waitForTimeout(300);
await ex.getByRole('button', { name: 'Save this view' }).click();
await page.getByLabel('Name for this view').fill('Late work'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(1200);
check('saved view listed and lit', await ex.locator('.jb-saved button.on', { hasText: 'Late work' }).count() === 1);
await ex.locator('.jb-clear').click(); await page.waitForTimeout(300);
await ex.locator('.jb-saved button', { hasText: 'Late work' }).click(); await page.waitForTimeout(600);
check('applying it brings its filter back', await ex.locator('.jb-qf', { hasText: 'Overdue' }).getAttribute('aria-pressed') === 'true');
// pin, open the page with it, copy a link
{
  await ex.getByRole('button', { name: 'Pin Late work to the menu' }).click(); await page.waitForTimeout(800);
  check('a pinned view sits at the top of the menu', await ex.locator('.vx-pin', { hasText: 'Late work' }).count() === 1);
  await ex.getByRole('button', { name: 'Open the page with Late work' }).click(); await page.waitForTimeout(800);
  await ex.locator('.jb-clear').click(); await page.waitForTimeout(300);
  await page.evaluate(() => sessionStorage.removeItem('pp.tasks.opened')); await page.goto(url('#/plan/tasks/timeline')); await page.reload(); await page.waitForTimeout(2500);
  check('a new visit opens with the default view', /#\/plan\/tasks$/.test(page.url()) && await ex.locator('.jb-qf', { hasText: 'Overdue' }).getAttribute('aria-pressed') === 'true', page.url());
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await ex.locator('.jb-arrbtn').click(); await ex.getByLabel('Order by', { exact: true }).selectOption('priority'); await page.waitForTimeout(200);
  await ex.getByRole('button', { name: 'Copy link to this view' }).click(); await page.waitForTimeout(300);
  const link = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check('the link carries the view', /#\/plan\/tasks\?view=[A-Za-z0-9_-]+$/.test(link), link.slice(0, 60));
  await ex.getByLabel('Order by', { exact: true }).selectOption('due'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  if (link) { await page.goto(link); await page.waitForTimeout(1500); check('the link opens with that order', /ordered by priority/.test(await page.locator('.jb-arr').innerText()) && /#\/plan\/tasks$/.test(page.url()), page.url()); }
  await ex.getByRole('button', { name: 'Stop opening with Late work' }).click(); await ex.getByRole('button', { name: 'Unpin Late work from the menu' }).click(); await page.waitForTimeout(800);
  check('unpinned again', await ex.locator('.vx-pins').count() === 0);
}
await ex.locator('.jb-ready button', { hasText: 'Everything by status' }).click(); await page.waitForTimeout(1200);
check('a ready-made view applies', /#\/plan\/tasks\/board/.test(page.url()) && await ex.locator('.jb-ready button.on', { hasText: 'Everything by status' }).count() === 1);

const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
check('export downloads a CSV', /^Tasks .*\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());

await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url('#/plan/tasks')); await page.waitForTimeout(1500);
check('phone: controls fold out on the page', await page.locator('details.jb-fold').count() === 1);
check('phone: no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
