// Your own fields on the Jobs and Tasks pages: shown on cards and in rows, as board columns and rows, and as an order.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });
const ex = page.locator('.rail-extra');
const arrange = async () => { if (!(await ex.locator('.jb-arrp').count())) { await ex.locator('.jb-arrbtn').click(); await page.waitForTimeout(200); } };

// set up the fields in Settings
await page.goto(url('#/settings/fields')); await page.waitForTimeout(2000);
const sel = (name) => page.locator('.cf-grid label').filter({ has: page.locator(`span:text-is("${name}")`) }).locator('select');
const addField = async (name, type, on, choices = '') => {
  await page.getByLabel('Name', { exact: true }).fill(name);
  await sel('Type').selectOption(type);
  await sel('On').selectOption(on);
  if (choices) await page.getByLabel('Choices, separated by commas').fill(choices);
  await page.getByRole('button', { name: 'Add the field' }).click(); await page.waitForTimeout(900);
};
check('fields can be put on tasks', (await sel('On').locator('option').allInnerTexts()).join('|') === 'Clients|Jobs|Tasks');
await addField('Complexity', 'choice', 'job', 'Simple, Normal, Hard');
await addField('Bank lines', 'number', 'job');
await addField('Effort', 'choice', 'task', 'Quick, Long');
check('the three fields are listed', await page.locator('table.grid tbody tr').count() === 3 && await page.locator('table.grid tbody tr', { hasText: 'Effort' }).locator('td', { hasText: 'Tasks' }).count() === 1);

// values for a few jobs, straight into the demo data
const jobs = await page.evaluate(() => {
  const g = window.__fakeGraph;
  const jl = g.state.lists.find((x) => x.displayName === 'PP Jobs');
  const cv = g.state.lists.find((x) => x.displayName === 'PP Custom Values');
  const open = jl.items.filter((i) => !/complete|cancel/i.test(String(i.fields.Status || ''))).slice(0, 4);
  const vals = [{ complexity: 'Hard', bank_lines: '900' }, { complexity: 'Simple', bank_lines: '40' }, { complexity: 'Hard', bank_lines: '120' }, { bank_lines: '5' }];
  open.forEach((j, n) => cv.items.push({ id: String(cv.nextItem++), fields: { Key: `CV-e2e-${n}`, Kind: 'job', EntityKey: j.fields.Key, ClientKey: j.fields.ClientKey, Json: JSON.stringify(vals[n]), Created: new Date().toISOString(), Modified: new Date().toISOString() } }));
  localStorage.setItem('pp.demo', JSON.stringify(g.state));
  return open.map((j) => String(j.fields.Key));
});
check('four jobs given values', jobs.length === 4);

// the Jobs board by a field
await page.goto(url('#/jobs/board')); await page.reload(); await page.waitForTimeout(2500);
const total = await page.locator('.jb-card').count();
await arrange();
const colOpts = await ex.getByLabel('Columns').locator('optgroup[label="Your fields"] option').allInnerTexts();
check('a choice field is offered as columns, a number field is not', colOpts.join('|') === 'Complexity', colOpts.join('|'));
await ex.getByLabel('Columns').selectOption({ label: 'Complexity' }); await page.waitForTimeout(500);
const heads = await page.locator('.jb-col h3').allInnerTexts();
check('columns follow the choices, with no value last', heads.join('|') === 'Simple|Hard|Complexity: not set' && await page.locator('.jb-card').count() === total, heads.join('|'));
check('the line above says so', /Columns by Complexity/.test(await page.locator('.jb-arr').innerText()));
// order by a number field, largest first
await ex.getByLabel('Order by', { exact: true }).selectOption({ label: 'Bank lines' }); await page.waitForTimeout(300);
await ex.getByRole('button', { name: /Direction: Smallest first/ }).click(); await page.waitForTimeout(300);
check('ordering by a number field, largest first', /ordered by Bank lines, largest first/.test(await page.locator('.jb-arr').innerText()));
// show both fields on the cards
const picker = ex.locator('.vx-fields');
await picker.locator('label', { hasText: 'Complexity' }).click(); await picker.locator('label', { hasText: 'Bank lines' }).click(); await page.waitForTimeout(300);
const hard = page.locator('.jb-col', { has: page.locator('h3', { hasText: /^Hard$/ }) });
const firstChips = async () => (await hard.locator('.jb-card').first().locator('.vx-chip small').allInnerTexts());
check('fields show on the cards in the order ticked', (await firstChips()).join('|') === 'Complexity|Bank lines', (await firstChips()).join('|'));
check('the larger number comes first', /900/.test(await hard.locator('.jb-card').first().locator('.vx-chips').innerText()));
await picker.getByRole('button', { name: 'Move Bank lines up' }).click(); await page.waitForTimeout(300);
check('moving a field up changes its place on the cards', (await firstChips()).join('|') === 'Bank lines|Complexity');
const emptyBefore = await page.locator('.vx-chip.empty').count();
await picker.locator('label', { hasText: 'Show empty fields' }).click(); await page.waitForTimeout(300);
check('Show empty fields shows a dash for fields with nothing in', emptyBefore === 0 && await page.locator('.vx-chip.empty').count() > 0);
await picker.locator('label', { hasText: 'Show empty fields' }).click();
// rows by the field
await ex.getByLabel('Columns').selectOption('status'); await ex.getByLabel('Rows').selectOption({ label: 'Complexity' }); await page.waitForTimeout(500);
const lanes = await page.locator('.bl-lanes > .bl-lane > summary').allInnerTexts();
check('rows by a field', lanes.length === 3 && /rows by Complexity/.test(await page.locator('.jb-arr').innerText()), lanes.map((t) => t.split('\n')[0]).join('|'));
await ex.getByLabel('Rows').selectOption('none');
// the list shows the fields as columns
await page.keyboard.press('Escape');
await page.locator('.rail a', { hasText: /^List$/ }).click(); await page.waitForTimeout(1200);
const ths = (await page.locator('.jb-t').first().locator('thead th').allInnerTexts()).map((t) => t.toLowerCase());
check('the list has a column for each field shown, in the same order', ths.indexOf('bank lines') >= 0 && ths.indexOf('bank lines') + 1 === ths.indexOf('complexity'), ths.join('|'));

// a field removed later doesn't break the view
await page.goto(url('#/settings/fields')); await page.waitForTimeout(1500);
page.once('dialog', (d) => d.accept());
await page.locator('table.grid tbody tr', { hasText: 'Complexity' }).getByRole('button', { name: 'Remove' }).click(); await page.waitForTimeout(900);
await page.goto(url('#/jobs/board')); await page.waitForTimeout(1500);
check('a removed field drops out of the board', await page.locator('.jb-card').count() === total && !(await page.locator('.jb-col h3').allInnerTexts()).includes('Hard') && await page.locator('.vx-chip small', { hasText: 'Complexity' }).count() === 0);

// tasks: a field on a task, then on the board
await page.goto(url('#/plan/tasks')); await page.waitForTimeout(1500);
await page.locator('.jb-actions').getByRole('button', { name: 'New task' }).click();
const pickClient = page.getByRole('combobox', { name: 'Client for the new task' });
await pickClient.click(); await page.waitForTimeout(250); await page.locator('.who-opt').first().click(); await page.waitForTimeout(300);
for (const t of ['Send the engagement letter', 'Check the bank feed']) { await page.locator('.tk-new input[aria-label="New task title"]').first().fill(t); await page.keyboard.press('Enter'); await page.waitForTimeout(1200); }
await page.getByRole('button', { name: 'Done', exact: true }).click();
await page.locator('.tk-list button', { hasText: 'Send the engagement letter' }).first().click(); await page.waitForTimeout(1200);
const effort = page.getByLabel('Effort');
check('the task panel has the task field', await effort.count() === 1);
await effort.selectOption('Long'); await page.waitForTimeout(1200);
await page.keyboard.press('Escape'); await page.waitForTimeout(500);
await page.locator('.rail a.rail-btn', { hasText: 'Board' }).click(); await page.waitForTimeout(1200);
await arrange();
await ex.getByLabel('Rows').selectOption({ label: 'Effort' }); await page.waitForTimeout(500);
const tlanes = (await page.locator('.bl-lanes > .bl-lane > summary').allInnerTexts()).map((t) => t.split('\n')[0].trim());
check('task board rows by a task field', tlanes.length === 2 && /Long/.test(tlanes[0]) && /not set/.test(tlanes[1]), tlanes.join('|'));
await ex.locator('.vx-fields label', { hasText: 'Effort' }).click(); await page.waitForTimeout(300);
check('the task card shows its field', await page.locator('.tv-card', { hasText: 'Send the engagement letter' }).locator('.vx-chip', { hasText: 'Long' }).count() === 1);
await ex.getByLabel('Rows').selectOption('none'); await page.keyboard.press('Escape');


// ---- the newer field types
await page.goto(url('#/settings/fields')); await page.waitForTimeout(1500);
await sel('Type').selectOption('progress');
check('progress can only go on jobs or tasks', !(await sel('On').locator('option').allInnerTexts()).includes('Clients'));
await addField('Done so far', 'progress', 'job');
await addField('Task progress', 'progress', 'task');
await addField('Areas', 'labels', 'job', 'Bank, VAT, Payroll');
await addField('Fee agreed', 'money', 'job');
await addField('Reviewer', 'person', 'job');
await addField('Contact email', 'email', 'job');
await addField('Website', 'url', 'job');
await addField('Background', 'longtext', 'job');
check('the new fields are listed', await page.locator('table.grid tbody tr').count() === 10, String(await page.locator('table.grid tbody tr').count()));

// fill them in on a job
await page.goto(url('#/jobs/board')); await page.waitForTimeout(1500);
const card = page.locator('.jb-card').first();
const cardClient = (await card.locator('.jb-cn').innerText()).trim();
await card.locator('.jb-cn').click(); await page.waitForTimeout(1500);
await page.getByRole('tab', { name: 'More', exact: true }).click(); await page.waitForTimeout(500);
const fieldIn = (name) => page.locator('label.field').filter({ has: page.locator(`span:text-is("${name}")`) });
check('progress is shown as worked out, not typed', await page.locator('.field', { hasText: 'Done so far' }).filter({ hasText: "the job's stages" }).count() === 1);
await page.locator('fieldset.cf-labels', { hasText: 'Areas' }).locator('label', { hasText: 'VAT' }).click(); await page.waitForTimeout(900);
await page.locator('fieldset.cf-labels', { hasText: 'Areas' }).locator('label', { hasText: 'Bank' }).click(); await page.waitForTimeout(900);
await fieldIn('Fee agreed').locator('input').fill('1,250'); await fieldIn('Fee agreed').locator('input').blur(); await page.waitForTimeout(900);
const staffOpts = await fieldIn('Reviewer').locator('option').allInnerTexts();
if (staffOpts.length > 1) { await fieldIn('Reviewer').locator('select').selectOption({ index: 1 }); await page.waitForTimeout(900); }
check('a person is chosen from the staff', staffOpts.length > 1, staffOpts.join('|'));
await fieldIn('Contact email').locator('input').fill('not an email'); await fieldIn('Contact email').locator('input').blur(); await page.waitForTimeout(600);
check('a bad email address is refused', await page.locator('.error-text', { hasText: 'should be an email address' }).count() === 1);
await fieldIn('Contact email').locator('input').fill('Accounts@Example.com'); await fieldIn('Contact email').locator('input').blur(); await page.waitForTimeout(900);
await fieldIn('Website').locator('input').fill('example.com'); await fieldIn('Website').locator('input').blur(); await page.waitForTimeout(900);
check('a long text field is a text box', await fieldIn('Background').locator('textarea').count() === 1);
await page.keyboard.press('Escape'); await page.waitForTimeout(600);
const stored = await page.evaluate(() => { const cv = window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Custom Values'); return cv.items.map((i) => i.fields.Json).filter((j) => /fee_agreed/.test(j)); });
const v = stored.length ? JSON.parse(stored[0]) : {};
check('values are tidied as they are saved', v.fee_agreed === '1250.00' && v.areas === 'Bank|VAT' && v.contact_email === 'accounts@example.com' && v.website === 'https://example.com' && !('done_so_far' in v), JSON.stringify(v));

// on the board
await arrange();
const colOpts2 = await ex.getByLabel('Columns').locator('optgroup[label="Your fields"] option').allInnerTexts();
check('a person can be columns; labels and long text cannot', colOpts2.includes('Reviewer') && !colOpts2.includes('Areas') && !colOpts2.includes('Background'), colOpts2.join('|'));
const ordOpts = await ex.getByLabel('Order by', { exact: true }).locator('optgroup[label="Your fields"] option').allInnerTexts();
check('progress and money can order; labels cannot', ordOpts.includes('Done so far') && ordOpts.includes('Fee agreed') && !ordOpts.includes('Areas'), ordOpts.join('|'));
for (const n of ['Done so far', 'Areas', 'Fee agreed', 'Website']) await ex.locator('.vx-fields label', { hasText: n }).click();
await page.waitForTimeout(400);
const mine = page.locator('.jb-card', { hasText: cardClient }).filter({ has: page.locator('.vx-chip', { hasText: '£' }) }).first();
const chips = await mine.locator('.vx-chip').allInnerTexts();
check('the card shows progress, labels, money and the website', chips.some((c) => /Done so far\s*\d+%/.test(c)) && chips.some((c) => /Bank, VAT/.test(c)) && chips.some((c) => /£1,250\.00/.test(c)) && chips.some((c) => /example\.com/.test(c) && !/https/.test(c)), chips.join(' / '));
const pcts = await page.locator('.vx-chip', { hasText: 'Done so far' }).allInnerTexts();
check('every job has its progress worked out', pcts.length === await page.locator('.jb-card').count(), `${pcts.length}`);
await page.keyboard.press('Escape');

// task progress from its subtasks
await page.evaluate(() => {
  const g = window.__fakeGraph; const l = g.state.lists.find((x) => x.displayName === 'PP Tasks');
  const parent = l.items.find((i) => i.fields.Title === 'Check the bank feed');
  const add = (Key, Title, Status) => l.items.push({ id: String(l.nextItem++), fields: { Key, Title, ClientKey: parent.fields.ClientKey, Status, Area: 'client', OwnerType: 'user', ParentTaskKey: parent.fields.Key, Created: new Date().toISOString(), Modified: new Date().toISOString() } });
  add('e2e-s1', 'Download the statements', 'Done'); add('e2e-s2', 'Match the receipts', 'Open');
  localStorage.setItem('pp.demo', JSON.stringify(g.state));
});
await page.goto(url('#/plan/tasks/board')); await page.reload(); await page.waitForTimeout(2500);
await arrange(); await ex.locator('.vx-fields label', { hasText: 'Task progress' }).click(); await page.waitForTimeout(400);
check('a task with half its subtasks done reads 50%', await page.locator('.tv-card', { hasText: 'Check the bank feed' }).locator('.vx-chip', { hasText: '50%' }).count() === 1);
check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
