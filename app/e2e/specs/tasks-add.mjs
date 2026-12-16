// Tasks: "Add task" at the foot of every list group and board column starts the task in that group; the list's grouping and the
// board's columns can be changed from the page itself; compact rows can be grouped too.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });
const searchPick = async (scope, text) => { const box = scope.locator('input[role=combobox]').first(); await box.click(); await box.fill(text); await page.waitForTimeout(250); await scope.locator('.who-opt').first().click(); await page.waitForTimeout(150); };
const taskRow = (title) => page.evaluate((t) => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Tasks').items.map((i) => i.fields).find((f) => f.Title === t), title);

await page.goto(url('#/plan/tasks')); await page.waitForTimeout(2500);
const groupBy = page.getByLabel('Group the list by');
check('the list can be grouped from the page, without opening Arrange', await groupBy.count() === 1 && await groupBy.inputValue() === 'client');

// with nothing to show, Add task is still there
const empty = page.locator('.jb-empty');
if (await empty.count()) {
  await empty.locator('.tk-addrow').click();
  await searchPick(empty, 'Brown');
  await empty.getByLabel('New task in the list', { exact: true }).fill('Send the engagement letter'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
}
check('a first task can be added from the empty list', await page.locator('.tk-group').filter({ hasText: 'Send the engagement letter' }).count() === 1);

// grouped by client: Add task in a client's group needs only the name
const group = page.locator('.tk-group').first();
const clientName = (await group.locator('.cu-pill').textContent()).trim();
check('every group has an Add task button', await page.locator('.tk-group').count() === await page.locator('.tk-group .tk-addrow').count() && await page.locator('.tk-group').count() >= 1);
await group.locator('.tk-addrow').click();
check('the client is known, so only the task name is asked', await group.locator('.tk-addform [role=combobox]').count() === 0 && await group.getByLabel(`New task in ${clientName}`, { exact: true }).count() === 1);
await group.getByLabel(`New task in ${clientName}`, { exact: true }).fill('Chase the VAT figures'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
check('it is added to that client\'s group', await page.locator('.tk-group', { hasText: clientName }).filter({ hasText: 'Chase the VAT figures' }).count() === 1);
check('and the box stays open for the next one', await group.getByLabel(`New task in ${clientName}`, { exact: true }).count() === 1 && await group.getByLabel(`New task in ${clientName}`, { exact: true }).inputValue() === '');
await group.getByLabel(`New task in ${clientName}`, { exact: true }).fill('Book the year-end call'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
check('a second one goes in too', await page.locator('.tk-group', { hasText: clientName }).filter({ hasText: 'Book the year-end call' }).count() === 1);
await group.getByRole('button', { name: 'Done', exact: true }).click();
check('Done closes the box', await group.locator('.tk-addform').count() === 0);

// grouped by priority: the task gets that priority, and the client is asked for
await page.evaluate(() => { const g = window.__fakeGraph; const t = g.state.lists.find((x) => x.displayName === 'PP Tasks').items.find((i) => i.fields.Title === 'Book the year-end call'); t.fields.Priority = 'high'; localStorage.setItem('pp.demo', JSON.stringify(g.state)); });
await page.reload(); await page.waitForTimeout(2500);
await groupBy.selectOption('priority'); await page.waitForTimeout(800);
const high = page.locator('.tk-group', { has: page.locator('.cu-pill', { hasText: /^High$/ }) });
check('grouping by priority works from the page', await high.count() === 1);
await high.locator('.tk-addrow').click();
check('without a client group, the client is asked for', await high.locator('.tk-addform [role=combobox]').count() === 1);
await high.getByLabel('New task in High', { exact: true }).fill('Urgent: file the confirmation statement'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
check('it won\'t add without a client', /Choose the client or category first/.test(await high.locator('[role=alert]').innerText().catch(() => '')));
await searchPick(high, 'acme');
await high.getByLabel('New task in High', { exact: true }).fill('Urgent: file the confirmation statement'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
const urgent = await taskRow('Urgent: file the confirmation statement');
check('with a client chosen it is added as high priority, for that client', urgent?.Priority === 'high' && !!urgent?.ClientKey && await high.getByText('Acme Ltd · Urgent: file the confirmation statement').count() === 1, JSON.stringify(urgent && { p: urgent.Priority, c: urgent.ClientKey }));
await high.getByRole('button', { name: 'Done', exact: true }).click();

// compact rows can be grouped, and keep Add task
await page.getByRole('button', { name: 'Arrange' }).click();
await page.getByText('Compact rows, every column').click(); await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Close arrange' }).click();
check('compact rows are grouped too', await page.locator('.tk-group .tv-table, .tk-group table').count() > 0 && await page.locator('.tk-group .tk-addrow').count() > 0, String(await page.locator('.tk-group').count()));
await page.getByRole('button', { name: 'Arrange' }).click();
await page.getByText('Compact rows, every column').click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Close arrange' }).click();

// board: Add task in a status column; columns by priority, with dragging changing the priority
await page.goto(url('#/plan/tasks/board')); await page.waitForTimeout(2000);
const cols = page.getByLabel('Board columns');
check('the board\'s columns can be changed from the page', await cols.count() === 1 && await cols.inputValue() === 'status');
const doing = page.locator('.tv-col', { has: page.locator('h3', { hasText: 'In progress' }) });
await doing.locator('.tk-addrow').click();
await searchPick(doing, 'Acme');
await doing.getByLabel('New task in In progress', { exact: true }).fill('Draft the accounts'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
check('a task added in a status column starts in that status', (await taskRow('Draft the accounts'))?.Status === 'In progress' && await doing.getByText('Draft the accounts').count() === 1);
await doing.getByRole('button', { name: 'Done', exact: true }).click();

await cols.selectOption('priority'); await page.waitForTimeout(800);
const heads = (await page.locator('.tv-col h3').allTextContents()).map((t) => t.replace(/\s*\d+$/, '').trim());
check('columns by priority', heads.includes('High') && heads.includes('No priority'), heads.join('|'));
const lowCol = page.locator('.tv-col', { has: page.locator('h3', { hasText: /^Low|^No priority/ }) }).first();
const card = page.locator('.tv-col', { has: page.locator('h3', { hasText: /^High/ }) }).locator('.tv-card', { hasText: 'Urgent: file the confirmation statement' });
await card.dragTo(lowCol); await page.waitForTimeout(1200);
const after = await taskRow('Urgent: file the confirmation statement');
check('dragging a card to another priority column changes its priority', after?.Priority !== 'high', after?.Priority);
check('the line above says what the columns are', /Columns by priority · drag a card to move it/.test(await page.locator('.jb-arr').innerText()));

await cols.selectOption('client'); await page.waitForTimeout(800);
check('columns by client, each with Add task', await page.locator('.tv-col .tk-addrow').count() === await page.locator('.tv-col').count() && await page.locator('.tv-col').count() > 1);
check('cards can\'t be dragged between client columns', await page.locator('.tv-card[draggable=true]').count() === 0);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/tasks-board-by-client.png` });
await cols.selectOption('status'); await page.waitForTimeout(300);

// the energy matrix (the Focus page's four boxes): on the board two by two; groups in the list
await cols.selectOption('energy'); await page.waitForTimeout(800);
const boxes = (await page.locator('.tv-col h3').allTextContents()).map((t) => t.replace(/\s*\d+$/, '').trim());
check('the energy matrix shows its four boxes, even empty ones', boxes.join('|') === 'Urgent · quick and needed soon|Deadline · thinking work with a date coming|Admin · routine, no rush|Creative · thinking work, no rush', boxes.join('|'));
check('laid out two by two', await page.locator('.tv-board.tv-grid').count() === 1 && await page.evaluate(() => { const c = [...document.querySelectorAll('.tv-grid > .tv-col')].map((x) => x.getBoundingClientRect()); return Math.abs(c[0].top - c[1].top) < 2 && c[2].top > c[0].bottom - 2; }));
const box = (name) => page.locator('.tv-col', { has: page.locator('h3', { hasText: new RegExp(`^${name}`) }) });
const today = new Date().toISOString().slice(0, 10);
await box('Urgent').locator('.tk-addrow').click();
await searchPick(box('Urgent'), 'Acme');
await box('Urgent').getByLabel(/^New task in Urgent/).fill('Pay the PAYE bill'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
const paye = await taskRow('Pay the PAYE bill');
check('a task added to Urgent is due today and stays in Urgent', paye?.DueDate === today && await box('Urgent').getByText('Pay the PAYE bill').count() === 1, JSON.stringify(paye && { d: paye.DueDate }));
await box('Urgent').getByRole('button', { name: 'Done', exact: true }).click();
// "tax plan" would be guessed as thinking work; added in Admin it's remembered as routine
await box('Admin').locator('.tk-addrow').click();
await searchPick(box('Admin'), 'Acme');
await box('Admin').getByLabel(/^New task in Admin/).fill('Draft the tax plan'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
check('a task added to Admin stays in Admin with no date', !(await taskRow('Draft the tax plan'))?.DueDate && await box('Admin').getByText('Draft the tax plan').count() === 1);
await box('Admin').getByRole('button', { name: 'Done', exact: true }).click();
await box('Admin').locator('.tv-card', { hasText: 'Draft the tax plan' }).dragTo(box('Creative')); await page.waitForTimeout(1000);
check('dragging Admin to Creative moves it there', await box('Creative').getByText('Draft the tax plan').count() === 1 && await box('Admin').getByText('Draft the tax plan').count() === 0);
await box('Creative').locator('.tv-card', { hasText: 'Draft the tax plan' }).dragTo(box('Deadline')); await page.waitForTimeout(1200);
check('dragging to Deadline makes it due today', (await taskRow('Draft the tax plan'))?.DueDate === today && await box('Deadline').getByText('Draft the tax plan').count() === 1);
await box('Urgent').locator('.tv-card', { hasText: 'Pay the PAYE bill' }).dragTo(box('Admin')); await page.waitForTimeout(1000);
check('a task due soon can be dragged down into Admin, keeping its date', await box('Admin').getByText('Pay the PAYE bill').count() === 1 && await box('Urgent').getByText('Pay the PAYE bill').count() === 0 && (await taskRow('Pay the PAYE bill'))?.DueDate === today);
await box('Deadline').locator('.tv-card', { hasText: 'Draft the tax plan' }).dragTo(box('Admin')); await page.waitForTimeout(1000);
check('and from Deadline into Admin', await box('Admin').getByText('Draft the tax plan').count() === 1);
await box('Admin').locator('.tv-card', { hasText: 'Pay the PAYE bill' }).dragTo(box('Urgent')); await page.waitForTimeout(1000);
check('and back up to Urgent', await box('Urgent').getByText('Pay the PAYE bill').count() === 1);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/tasks-energy.png` });
await cols.selectOption('status'); await page.waitForTimeout(300);
await page.goto(url('#/plan/tasks')); await page.waitForTimeout(1500);
await page.getByLabel('Group the list by').selectOption('energy'); await page.waitForTimeout(800);
check('the list can be grouped by energy too', await page.locator('.tk-group .cu-pill', { hasText: /Admin/i }).count() === 1);

// the client box is a search; the practice's own categories are listed under "Not for a client"
await page.goto(url('#/settings/task-categories')); await page.waitForTimeout(1500);
const catNames = async () => (await page.locator('.tc-row strong').allTextContents()).join('|');
check('Settings has task categories, starting with Admin, Marketing and Sales', await catNames() === 'Admin|Marketing|Sales', await catNames());
await page.getByLabel('New category').fill('Training'); await page.getByRole('button', { name: 'Add category' }).click(); await page.waitForTimeout(800);
await page.getByLabel('New category').fill('training'); await page.getByRole('button', { name: 'Add category' }).click(); await page.waitForTimeout(400);
check('a category can be added, but not twice', await catNames() === 'Admin|Marketing|Sales|Training' && /already a category/.test(await page.locator('[role=alert]').innerText()));
await page.goto(url('#/plan/tasks')); await page.waitForTimeout(1500);
await page.locator('.jb-actions').getByRole('button', { name: 'New task' }).click();
const who = page.getByRole('combobox', { name: 'Client for the new task' });
await who.click(); await who.fill('br'); await page.waitForTimeout(250);
const hits = await page.locator('.who-opt').allTextContents();
check('typing shows matching clients first', hits[0] === 'Brown & Co', hits.join('|'));
await who.fill('train'); await page.waitForTimeout(250);
check('and categories under Not for a client', await page.locator('.who-head').innerText().then((t) => /not for a client/i.test(t)) && (await page.locator('.who-opt').allTextContents()).join('|') === 'Training');
await page.keyboard.press('Enter'); await page.waitForTimeout(300);
await page.getByLabel('New task title').fill('Book the CPD course'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
const cpd = await taskRow('Book the CPD course');
check('a task can be added for a category, with no client', cpd?.Category === 'Training' && !cpd?.ClientKey && cpd?.Area === 'practice', JSON.stringify(cpd && { c: cpd.Category, k: cpd.ClientKey, a: cpd.Area }));
await page.getByRole('button', { name: 'Done', exact: true }).click();
await groupBy.selectOption('client'); await page.waitForTimeout(800);
const training = page.locator('.tk-group', { has: page.locator('.cu-pill', { hasText: /^Training$/ }) });
check('it shows in its own group on the Tasks page', await training.getByText('Book the CPD course').count() === 1);
await training.locator('.tk-addrow').click();
check('Add task in a category group needs only the name', await training.locator('.tk-addform [role=combobox]').count() === 0);
await training.getByLabel('New task in Training', { exact: true }).fill('Renew the AAT membership'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
check('and adds to that category', (await taskRow('Renew the AAT membership'))?.Category === 'Training');
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/tasks-categories.png` });
await page.goto(url('#/settings/task-categories')); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Rename Training' }).click();
await page.getByLabel('New name for Training').fill('Learning'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(1500);
check('renaming a category moves its tasks with it', (await taskRow('Book the CPD course'))?.Category === 'Learning' && (await taskRow('Renew the AAT membership'))?.Category === 'Learning' && /2 tasks moved/.test(await page.locator('[role=status]').innerText()));

// clicking a task opens its panel: the name, properties, description and links, laid out like ClickUp
await page.goto(url('#/plan/tasks')); await page.waitForTimeout(1500);
check('the list has column names and a status ring on each line', await page.locator('.tl-head').count() === 1 && await page.locator('.tl-row .tl-status').count() === await page.locator('.tl-row').count());
await page.locator('.tl-title', { hasText: 'Pay the PAYE bill' }).click(); await page.waitForTimeout(1000);
const sheet = page.locator('.drawer.tp-drawer');
check('the panel shows where the task belongs and its name', /Acme Ltd/.test(await sheet.locator('.tp-crumb').innerText()) && await sheet.getByLabel('Task name').inputValue() === 'Pay the PAYE bill');
check('and its properties', (await sheet.locator('.tp-label').allTextContents()).map((x) => x.replace(/^\d+/, '')).join('|') === 'Status|Assignee|Dates|Priority|Tags|For', (await sheet.locator('.tp-label').allTextContents()).join('|'));
await sheet.getByLabel('Priority', { exact: true }).selectOption('medium'); await page.waitForTimeout(700);
await sheet.getByLabel('Tags', { exact: true }).fill('payroll, monthly'); await sheet.getByLabel('Tags', { exact: true }).press('Enter'); await page.waitForTimeout(700);
await sheet.getByLabel('Description').fill('Due by the 22nd'); await sheet.getByLabel('Task name').click(); await page.waitForTimeout(700);
await sheet.getByLabel('Task name').fill('Pay the PAYE bill for December'); await sheet.getByLabel('Task name').press('Enter'); await page.waitForTimeout(900);
const pb = await taskRow('Pay the PAYE bill for December');
check('priority, tags, description and name save from the panel', pb?.Priority === 'medium' && pb?.Tags === 'payroll, monthly' && pb?.Description === 'Due by the 22nd', JSON.stringify(pb && { p: pb.Priority, t: pb.Tags, d: pb.Description }));
await sheet.getByLabel('Status', { exact: true }).selectOption('In progress'); await page.waitForTimeout(800);
check('and the status', (await taskRow('Pay the PAYE bill for December'))?.Status === 'In progress');
const forBox = sheet.locator('input[role=combobox]'); await forBox.click(); await forBox.fill('Sales'); await page.waitForTimeout(250); await page.locator('.who-opt', { hasText: 'Sales' }).click(); await page.waitForTimeout(900);
const moved = await taskRow('Pay the PAYE bill for December');
check('a task can be moved from a client to a category', moved?.Category === 'Sales' && !moved?.ClientKey, JSON.stringify(moved && { c: moved.Category, k: moved.ClientKey }));
await sheet.getByRole('button', { name: /Add subtask/ }).click();
await sheet.getByLabel('New task title').fill('Check the payslips'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
check('a subtask can be added from the panel', (await taskRow('Check the payslips'))?.ParentTaskKey === moved?.Key && await sheet.locator('.tp-section .tl-row', { hasText: 'Check the payslips' }).count() === 1);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/task-sheet.png` });
await page.keyboard.press('Escape');

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
