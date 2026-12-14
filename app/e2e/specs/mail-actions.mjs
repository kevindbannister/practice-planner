// Email reader: reply, reply all, forward, make task, flag, mark unread, delete (with Undo), report junk, print,
// open in a new window, and the client panel and deadline chips.
import { boot, url } from '../harness.mjs';
const { b, page, errs, base } = await boot({ width: 1440, height: 940 });
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const mutate = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); (${fn})(s); localStorage.setItem('pp.demo', JSON.stringify(s)); })()`);
const demo = (fn) => page.evaluate(`(() => { const s = JSON.parse(localStorage.getItem('pp.demo')); return (${fn})(s); })()`);
const rowsOf = (s, name) => { const l = s.lists.find((x) => x.displayName === name); return (l.items || l.rows).map((r) => r.fields || r); };

await page.goto(url('#/comms')); await page.waitForTimeout(1500);
// Jo Bright is client C1, with an open job due soon
await mutate(`(s) => {
  const rows = (name) => { const l = s.lists.find((x) => x.displayName === name); return (l.items || l.rows).map((r) => r.fields || r); };
  for (const f of rows('PP Clients')) { if (f.Key === 'C1') f.Email = 'jo@brightbakes.example'; if (f.Key === 'C2') f.Email = 'sam@leeplumbing.example'; }
  const d = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
  const j = rows('PP Jobs').find((x) => x.ClientKey === 'C1' && x.Status !== 'Complete');
  if (j) { j.Deadline = d; j.StageName = 'Records in'; }
}`);
await page.reload(); await page.waitForTimeout(3000);

const jo = page.locator('.mail-row', { hasText: 'VAT return question' }).first();
const chip = await jo.locator('.chip.blue').innerText().catch(() => '');
check('client chip carries the next deadline', /·.*(due|late) /.test(chip), chip);
await jo.click(); await page.waitForTimeout(1500);
const bar = page.getByRole('toolbar', { name: 'Message actions' });
for (const name of ['Reply', 'Reply all', 'Forward', 'Make task', 'Flag', 'Mark unread', 'Archive', 'Delete', 'Report junk', 'Print', 'Open in a new window']) {
  check(`toolbar has ${name}`, await bar.getByRole('button', { name, exact: true }).count() === 1);
}
check('client panel shows open jobs', await page.locator('.mr-client .mr-job').count() > 0 && /open job/.test(await page.locator('.mr-client summary').innerText()));
check('client panel job has a due chip', await page.locator('.mr-client .mr-job .jb-dl').count() > 0);
await page.screenshot({ path: `${base}/mail-actions/reader.png` });

// Reply: typed here, sent as a reply to Jo
await bar.getByRole('button', { name: 'Reply', exact: true }).click();
const box = page.getByRole('group', { name: 'Reply' });
check('reply box says who it goes to', /To Jo Bright/.test(await box.innerText()));
await box.getByRole('textbox').fill('Yes, the van goes through the return.');
await page.screenshot({ path: `${base}/mail-actions/reply.png` });
await box.getByRole('button', { name: 'Send' }).click(); await page.waitForTimeout(1200);
check('reply sent', /Sent to Jo Bright/.test(await page.locator('.mr-note').innerText().catch(() => '')));
check('the reply is in Sent Items', await demo(`(s) => s.mailbox.some((x) => x.folder === 'sent' && x.subject === 'RE: VAT return question' && /van goes through/.test(x.body))`));

// Forward: needs an address; Save as draft keeps it in Drafts, nothing sent
await bar.getByRole('button', { name: 'Forward', exact: true }).click();
const fwd = page.getByRole('group', { name: 'Forward' });
await fwd.getByRole('textbox', { name: 'Forward message' }).fill('FYI');
check('forward waits for an address', await fwd.getByRole('button', { name: 'Send' }).isDisabled());
await fwd.getByRole('textbox', { name: 'Forward to' }).fill('pat@colleague.example');
await fwd.getByRole('button', { name: 'Save as draft' }).click(); await page.waitForTimeout(1000);
check('forward saved as a draft', /Drafts\. Nothing was sent/.test(await page.locator('.mr-note').innerText()) && await demo(`(s) => s.mailbox.some((x) => x.folder === 'drafts' && x.subject === 'FW: VAT return question' && x.to[0].address === 'pat@colleague.example')`));

// Make task: client, job, due date from "by Friday"
await bar.getByRole('button', { name: 'Make task' }).click();
const tb = page.getByRole('group', { name: 'Make it a task' });
check('task title prefilled', /Reply to .*VAT return question/.test(await tb.getByRole('textbox', { name: 'Task' }).inputValue()));
check('client prefilled', await tb.getByRole('combobox', { name: 'Client' }).inputValue() === 'C1');
const due = await tb.getByLabel('Due').inputValue();
const fri = await page.evaluate(() => { const d = new Date(); const n = (5 - ((d.getDay() + 6) % 7 + 1) + 7) % 7; d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); });
check('due date read from "by Friday"', due === fri && /by friday/.test(await tb.innerText()), `${due} vs ${fri}`);
const jobOpts = await tb.getByRole('combobox', { name: 'Job' }).locator('option').count();
if (jobOpts > 1) await tb.getByRole('combobox', { name: 'Job' }).selectOption({ index: 1 });
await page.screenshot({ path: `${base}/mail-actions/task.png` });
await tb.getByRole('button', { name: 'Make task', exact: true }).click(); await page.waitForTimeout(1500);
const task = await demo(`(s) => { const l = s.lists.find((x) => x.displayName === 'PP Tasks'); return (l.items || l.rows).map((r) => r.fields || r).find((t) => /VAT return question/.test(t.Title)); }`);
check('task made with client, job and due date', !!task && task.ClientKey === 'C1' && task.DueDate === fri && (jobOpts < 2 || !!task.JobKey), JSON.stringify(task && { c: task.ClientKey, d: task.DueDate, j: task.JobKey }));
check('button shows task made', await bar.getByRole('button', { name: 'Task made' }).isDisabled());

// Flag and mark unread
await bar.getByRole('button', { name: 'Flag', exact: true }).click(); await page.waitForTimeout(600);
check('flagged in Outlook', await demo(`(s) => s.mailbox.find((x) => x.id === 'in-1').flagged`));
await bar.getByRole('button', { name: 'Mark unread' }).click(); await page.waitForTimeout(600);
check('marked unread', await demo(`(s) => !s.mailbox.find((x) => x.id === 'in-1').read`) && await jo.evaluate((e) => e.classList.contains('unread')));

// Print: a hidden copy with no scripts
await page.evaluate(() => { window.__printed = 0; });
await bar.getByRole('button', { name: 'Print' }).click(); await page.waitForTimeout(800);
const pf = await page.evaluate(() => { const f = document.getElementById('mail-print'); return f ? { doc: f.getAttribute('srcdoc') || '', sb: f.getAttribute('sandbox') } : null; });
check('print copy made, sandboxed without scripts', !!pf && /VAT return question/.test(pf.doc) && /From<\/th><td>Jo Bright/.test(pf.doc) && !/allow-scripts/.test(pf.sb), pf && pf.sb);

// Open in a new window
const [pop] = await Promise.all([page.context().waitForEvent('page'), bar.getByRole('button', { name: 'Open in a new window' }).click()]);
await pop.waitForLoadState(); await pop.waitForTimeout(3000);
check('new window shows the email', pop.url().includes('#/comms/read/in-1') && await pop.locator('.mail-window h2', { hasText: 'VAT return question' }).count() === 1);
check('new window has the actions, without another new-window button', await pop.getByRole('button', { name: 'Reply all' }).count() === 1 && await pop.getByRole('button', { name: 'Open in a new window' }).count() === 0);
await pop.screenshot({ path: `${base}/mail-actions/window.png` });
await pop.close();

// Delete: gone from the list, the next email opens, Undo brings it back
const before = await page.locator('.mail-rows .mail-row').count();
await bar.getByRole('button', { name: 'Delete' }).click(); await page.waitForTimeout(1200);
check('deleted: in Deleted Items', await demo(`(s) => s.mailbox.find((x) => x.id === 'in-1').folder === 'deleted'`));
check('deleted: out of the list', await page.locator('.mail-rows .mail-row').count() === before - 1 && await page.locator('.mail-row', { hasText: 'VAT return question' }).count() === 0);
check('next email opened', await page.locator('.mail-read h2').count() === 1 && !/VAT return question/.test(await page.locator('.mail-read h2').innerText()));
check('Undo offered', /Moved to Deleted Items/.test(await page.locator('.mail-toast').innerText()));
await page.screenshot({ path: `${base}/mail-actions/deleted.png` });
await page.locator('.mail-toast').getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(2000);
check('Undo moves it back', await demo(`(s) => s.mailbox.find((x) => x.id === 'in-1').folder === 'inbox'`) && await page.locator('.mail-row', { hasText: 'VAT return question' }).count() === 1);

// Report junk
await page.locator('.mail-row', { hasText: "This week's newsletter" }).click(); await page.waitForTimeout(1000);
await bar.getByRole('button', { name: 'Report junk' }).click(); await page.waitForTimeout(1200);
check('junk: moved to Junk Email', await demo(`(s) => s.mailbox.find((x) => x.id === 'in-4').folder === 'junk'`) && /Junk Email/.test(await page.locator('.mail-toast').innerText()));

// Archive: always on the toolbar
await page.locator('.mail-row', { hasText: 'Lunch on Thursday?' }).click(); await page.waitForTimeout(1000);
await bar.getByRole('button', { name: 'Archive', exact: true }).click(); await page.waitForTimeout(1200);
check('archive: moved to Archive', await demo(`(s) => s.mailbox.find((x) => x.id === 'in-5').folder === 'archive'`) && /Moved to Archive/.test(await page.locator('.mail-toast').innerText()));

// Email views as buttons in the menu
const btns = await page.locator('.rail-btns .rail-btn > span').allInnerTexts();
check('Mailbox and Flagged are view buttons', btns.includes('Mailbox') && btns.includes('Flagged emails'), btns.join('|'));

// phone: toolbar wraps, nothing off screen
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('phone: no sideways scroll', over <= 1, String(over));
await page.screenshot({ path: `${base}/mail-actions/phone.png` });

check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n'));
await b.close();
