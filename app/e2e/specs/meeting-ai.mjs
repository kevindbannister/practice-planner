// The AI on meeting notes (demo stand-in): new photos and PDF pages are read on their own, the meeting is tidied into a summary,
// decisions, actions and what else was noticed; later changes are pointed out, not overwritten; nothing becomes a task by itself.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });

await page.goto(url('#/home')); await page.waitForTimeout(2000);
const client = await page.evaluate(() => {
  const g = window.__fakeGraph; const list = (n) => g.state.lists.find((x) => x.displayName === n);
  const c = list('PP Clients').items.map((i) => i.fields).filter((f) => f.Status !== 'Archived')[2];
  const ml = list('PP Meetings'); const now = new Date().toISOString();
  ml.items.push({ id: String(ml.nextItem++), fields: { Key: 'e2e-ai-m', Title: `Advisory: ${c.Title}`, ClientKey: c.Key, Kind: 'meeting', Template: 'advisory', Status: 'done', When: '2026-12-15T10:00', Minutes: 60, Agenda: '[]', Decisions: '[]', Actions: '[]', Created: now, Modified: now } });
  localStorage.setItem('pp.demo', JSON.stringify(g.state));
  return c.Key;
});
await page.reload(); await page.waitForTimeout(2000);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==', 'base64');
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

await page.goto(url('#/comms/meetings/e2e-ai-m')); await page.waitForTimeout(2000);
const card = page.locator('section[aria-labelledby="mn-h"]');
await card.locator('input[type=file]').setInputFiles([{ name: 'handwritten.png', mimeType: 'image/png', buffer: png }]);
await page.waitForTimeout(5000);
const photo = card.locator('.mn-item', { hasText: 'handwritten' });
check('a new photo is read by the AI on its own, and marked so', await photo.locator('.chip', { hasText: 'Read by AI' }).count() === 1);
const summary = await page.getByLabel('Summary', { exact: true }).inputValue();
check('then the meeting is tidied up on its own', summary.length > 0, summary);
check('decisions come from the notes', await page.getByLabel('Decision 1').inputValue().catch(() => '') === 'pay a dividend in March');
check('actions are listed but not made into tasks', await page.getByLabel('Action 1').inputValue().catch(() => '') === 'send the dividend paperwork'
  && await page.evaluate(() => !window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Tasks').items.some((i) => String(i.fields.CaptureKey || '').startsWith('mtg:e2e-ai-m'))));
check('risks the AI noticed are shown as suggestions', await page.getByLabel('Risks 1').inputValue().catch(() => '') === 'one customer is most of the income');
check('it says the AI tidied it up', await page.getByText(/Tidied up by AI on/).count() === 1);
await page.waitForTimeout(2000); // autosave
const row = await page.evaluate(() => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Meetings').items.map((i) => i.fields).find((f) => f.Key === 'e2e-ai-m'));
check('the insights and when the AI ran are saved', JSON.parse(row.Insights || '{}').risks?.[0] === 'one customer is most of the income' && !!row.AiAt && !!row.AiFrom);

// a later note is pointed out, not tidied over
await card.getByRole('button', { name: 'Write a note' }).click();
await card.getByLabel('Note', { exact: true }).fill('Client also asked about selling the van');
await card.getByRole('button', { name: 'Save note' }).click(); await page.waitForTimeout(2500);
check('a change after the tidy-up is pointed out', await page.getByText('The notes have changed since the AI tidied up.').count() === 1);
check('and the summary is left as it was', await page.getByLabel('Summary', { exact: true }).inputValue() === summary);
await page.getByRole('button', { name: 'Tidy up again' }).first().click(); await page.waitForTimeout(2000);
check('tidying again clears the warning and can be undone', await page.getByText('The notes have changed since the AI tidied up.').count() === 0 && await page.getByRole('button', { name: 'Undo AI tidy-up' }).count() === 1);

// with the setting off, nothing happens by itself; the button still reads a PDF's pages
await page.getByLabel(/Let the AI read new photos/).uncheck(); await page.waitForTimeout(1200);
await card.locator('input[type=file]').setInputFiles([{ name: 'Samsung note.pdf', mimeType: 'application/pdf', buffer: pdf }]);
await page.waitForTimeout(3000);
const pdfItem = card.locator('.mn-item', { hasText: 'Samsung note' });
check('with the setting off a new PDF waits', await pdfItem.locator('.chip', { hasText: 'Read by AI' }).count() === 0);
await pdfItem.locator('.mn-toggle').click();
await pdfItem.getByRole('button', { name: 'Read the handwriting with AI' }).click(); await page.waitForTimeout(4000);
check('asked, the AI reads the PDF page', await pdfItem.locator('.chip', { hasText: 'Read by AI' }).count() === 1 && /Demo reading of 1 page\./.test(await pdfItem.locator('.mn-text').innerText().catch(() => '')));
check('the setting is kept', await page.evaluate(() => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Settings').items.some((i) => i.fields.Key === 'meetings.autoAi' && i.fields.Value === 'false')));
check('the insights are still shown after tidying again', await page.locator('.mt-insights').count() === 1);
await page.locator('.mt-insights').scrollIntoViewIfNeeded().catch(() => undefined);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/meeting-ai.png` });

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
