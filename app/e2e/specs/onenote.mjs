// OneNote (demo stand-in for the practice site's notebook): set up the shared notebook, start a meeting's page from XProFlow,
// bring typed text, handwriting and pictures back with Sync now, keep text corrected here when the page changes, take the
// OneNote version when asked, bring new Inbox pages into the notes inbox, and flag (never delete) a page removed from OneNote.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });

await page.goto(url('#/home')); await page.waitForTimeout(2000);
const client = await page.evaluate(() => {
  const g = window.__fakeGraph; const list = (n) => g.state.lists.find((x) => x.displayName === n);
  const c = list('PP Clients').items.map((i) => i.fields).filter((f) => f.Status !== 'Archived')[1];
  const ml = list('PP Meetings'); const now = new Date().toISOString();
  ml.items.push({ id: String(ml.nextItem++), fields: { Key: 'e2e-on-m', Title: `Advisory: ${c.Title}`, ClientKey: c.Key, Kind: 'meeting', Template: 'advisory', Status: 'planned', When: '2026-12-15T14:00', Minutes: 60, Location: 'Office', Agenda: JSON.stringify([{ item: 'Year-end planning', notes: '' }]), Decisions: '[]', Actions: '[]', Created: now, Modified: now } });
  localStorage.setItem('pp.demo', JSON.stringify(g.state));
  return c;
});
await page.reload(); await page.waitForTimeout(2000);

// set up
await page.goto(url('#/comms/notes')); await page.waitForTimeout(1500);
const box = page.locator('section[aria-labelledby="on-h"]');
check('the notes inbox has a OneNote box', await box.count() === 1);
await box.getByRole('button', { name: 'Set up the notebook' }).click(); await page.waitForTimeout(2500);
check('setting up says the notebook is ready', await box.getByText('The notebook is ready.').count() === 1);
const setup = await page.evaluate(() => {
  const g = window.__fakeGraph; const s = g.state.lists.find((x) => x.displayName === 'PP Settings').items.find((i) => i.fields.Key === 'onenote.config');
  const nb = g.state.onenote?.notebooks || [];
  return { saved: !!s, books: nb.map((n) => n.displayName), sections: nb.flatMap((n) => n.sections.map((x) => x.displayName)) };
});
check('the "Client Meetings" notebook with Meetings and Inbox is made, and remembered', setup.saved && setup.books.join() === 'Client Meetings' && setup.sections.sort().join() === 'Inbox,Meetings', JSON.stringify(setup));
await box.getByRole('button', { name: 'Set up the notebook' }).count().then((n) => check('then it offers Sync now instead', n === 0));
check('Sync now is offered', await box.getByRole('button', { name: 'Sync now' }).count() === 1);

// OneNote's passing server errors are tried again; anything else says what Microsoft said and where
await page.evaluate(() => window.__fakeGraph.oneNoteFail({ status: 502, message: 'Bad gateway' }));
await box.getByRole('button', { name: 'Sync now' }).click(); await page.waitForTimeout(4500);
check('a passing server error is tried again', /Synced: nothing new/.test(await box.locator('[role=status]').innerText().catch(() => '')) && await box.locator('[role=alert]').count() === 0);
await page.evaluate(() => window.__fakeGraph.oneNoteFail({ status: 400, code: '20117', message: 'An invalid request' }));
await box.getByRole('button', { name: 'Sync now' }).click(); await page.waitForTimeout(2000);
const failText = await box.locator('[role=alert]').innerText().catch(() => '');
check('a refusal says which step and what Microsoft said', /couldn't list the pages in the Meetings section/.test(failText) && /Microsoft said: 400 20117 – An invalid request/.test(failText), failText);

// start the meeting's page
await page.goto(url('#/comms/meetings/e2e-on-m')); await page.waitForTimeout(2000);
const card = page.locator('section[aria-labelledby="mn-h"]');
await card.getByRole('button', { name: 'Notes in OneNote' }).click(); await page.waitForTimeout(2500);
check('once started, the meeting offers Open in OneNote', await card.getByRole('link', { name: 'Open in OneNote' }).count() >= 1 && await card.getByRole('button', { name: 'Notes in OneNote' }).count() === 0);
const started = await page.evaluate(() => {
  const g = window.__fakeGraph; const sec = g.state.onenote.notebooks[0].sections.find((s) => s.displayName === 'Meetings');
  const note = g.state.lists.find((x) => x.displayName === 'PP Meeting Notes').items.map((i) => i.fields).find((f) => f.MeetingKey === 'e2e-on-m' && f.Source === 'onenote');
  return { pages: sec.pages.map((p) => ({ id: p.id, title: p.title, html: p.html })), note };
});
const pg = started.pages[0];
check('a page is made in Meetings, titled with the date and client', started.pages.length === 1 && pg.title.includes(client.Title) && pg.title.startsWith('2026-12-15'), pg?.title);
check('the page starts with the agenda', /Year-end planning/.test(pg?.html || ''));
check('the meeting gets a OneNote note linked to the page', !!started.note && started.note.SourceId === pg.id);
check('a long OneNote link (as on SharePoint) is saved in full', (started.note?.SourceLink || '').length > 255 && !started.note.SourceUrl, String((started.note?.SourceLink || '').length));

// write on the page (typed and pen), then sync
await page.evaluate((id) => window.__fakeGraph.oneNoteEdit(id, {
  html: '<html><head><title>x</title></head><body><h2>Year-end planning</h2><p>Client wants to buy a van in March</p></body></html>',
  ink: '<inkml:ink><inkml:trace>10 10, 60 10, 60 60</inkml:trace><inkml:trace>80 10, 120 60</inkml:trace></inkml:ink>',
}), pg.id);
await page.goto(url('#/comms/notes')); await page.waitForTimeout(1500);
await box.getByRole('button', { name: 'Sync now' }).click(); await page.waitForTimeout(3000);
check('Sync now reports the updated page', /Synced: .*1 updated/.test(await box.locator('[role=status]').innerText().catch(() => '')), await box.locator('[role=status]').innerText().catch(() => ''));
await page.goto(url('#/comms/meetings/e2e-on-m')); await page.waitForTimeout(6000);
let item = card.locator('.mn-item').first();
check('the handwriting is saved as a picture with the note', await item.getByText(/handwriting\.png/).count() === 1);
await item.locator('.mn-toggle').click();
const text1 = await item.locator('.mn-text').innerText().catch(() => '');
check('the typed text comes back', text1.includes('Client wants to buy a van in March'), text1);
check('and the AI reads the handwriting, added below it', /Handwriting and pictures \(read by AI\):\nDemo reading of 1 page/.test(text1));

// correct the text here; then the page changes: the correction is kept and the change flagged
await item.getByRole('button', { name: /Correct the text|Type the text/ }).click();
await item.getByLabel(/^Text of/).fill('Client wants to buy a van in April (corrected)');
await item.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(1500);
await page.evaluate((id) => window.__fakeGraph.oneNoteEdit(id, { html: '<html><body><p>Client wants to buy a van in March</p><p>Also a new laptop</p></body></html>', ink: '' }), pg.id);
await page.goto(url('#/comms/notes')); await page.waitForTimeout(1500);
await box.getByRole('button', { name: 'Sync now' }).click(); await page.waitForTimeout(3000);
check('a page changed after a correction is reported as kept', /1 kept as corrected here/.test(await box.locator('[role=status]').innerText().catch(() => '')));
await page.goto(url('#/comms/meetings/e2e-on-m')); await page.waitForTimeout(2500);
item = card.locator('.mn-item').first();
check('the note says it changed in OneNote', await item.locator('.chip', { hasText: 'Changed in OneNote' }).count() === 1);
await item.locator('.mn-toggle').click();
check('and the corrected text is not overwritten', (await item.locator('.mn-text').innerText()).includes('(corrected)'));
await item.getByRole('button', { name: 'Use the OneNote version' }).click(); await page.waitForTimeout(3000);
const text2 = await item.locator('.mn-text').innerText().catch(() => '');
check('asked, the OneNote version replaces it', text2.includes('Also a new laptop') && !text2.includes('(corrected)') && await item.locator('.chip', { hasText: 'Changed in OneNote' }).count() === 0, text2);

// a page started in OneNote's Inbox section arrives in the notes inbox, with its picture
const png = [...Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==', 'base64')];
const inboxId = await page.evaluate((bytes) => window.__fakeGraph.oneNoteAdd('Inbox', 'Call with the bank', '<html><body><p>Bank will renew the overdraft</p></body></html>', { image: { type: 'image/png', bytes: new Uint8Array(bytes) } }), png);
await page.goto(url('#/comms/notes')); await page.waitForTimeout(1500);
await box.getByRole('button', { name: 'Sync now' }).click(); await page.waitForTimeout(3000);
check('Sync now reports the new page', /1 new page/.test(await box.locator('[role=status]').innerText().catch(() => '')));
const waiting = page.locator('.mn-item', { hasText: 'Call with the bank' });
check('the new page waits in the notes inbox', await waiting.count() === 1);
check('with its picture saved', await waiting.getByText(/picture 1\.png/).count() === 1);

// a page deleted in OneNote is flagged, never deleted here
await page.evaluate((id) => window.__fakeGraph.oneNoteDelete(id), inboxId);
await box.getByRole('button', { name: 'Sync now' }).click(); await page.waitForTimeout(3000);
check('a deleted page is flagged', await waiting.locator('.chip', { hasText: 'Removed from OneNote' }).count() === 1);
check('and the note is kept', await page.evaluate(() => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Meeting Notes').items.some((i) => i.fields.Title === 'Call with the bank')));
check('nothing in OneNote was deleted or edited by XProFlow', await page.evaluate(() => !window.__fakeGraph.calls.some((c) => c.method === 'DELETE' && /onenote/.test(c.path) || c.method === 'PATCH' && /onenote/.test(c.path))));
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/onenote.png` });

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
