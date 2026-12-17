// Meeting notes: write a note, add photos and files to a meeting (kept in the practice's SharePoint), and file notes from the inbox.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });

await page.goto(url('#/clients')); await page.waitForTimeout(2000);
const client = await page.evaluate(() => {
  const c = window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Clients').items.map((i) => i.fields).find((f) => f.Status !== 'Archived');
  return { key: c.Key, title: c.Title };
});
const files = () => page.evaluate(() => (window.__fakeGraph.state.files || []).map((f) => f.path));

// choosing the sort of meeting from the tiles opens it (this once failed: "This screen didn't load properly", React error 310)
await page.goto(url('#/comms/meetings/new?kind=meeting&template=')); await page.waitForTimeout(2000);
check('the new meeting page offers the sorts of meeting', await page.locator('.template-card').count() > 1);
await page.locator('.template-card').first().click(); await page.waitForTimeout(1200);
check('clicking a tile opens the meeting, without an error', await page.locator('.template-card').count() === 0 && !/didn't load properly/.test(await page.locator('body').innerText()), errs.slice(-1).join(''));

// a new meeting saves itself once it has a client and a template
await page.goto(url(`#/comms/meetings/new?client=${encodeURIComponent(client.key)}&kind=meeting&template=year-end`)); await page.waitForTimeout(2500);
const card = page.locator('section[aria-labelledby="mn-h"]');
check('the notes card shows once the meeting is saved', await card.count() === 1, page.url());

// a typed note
await card.getByRole('button', { name: 'Write a note' }).click();
await card.getByLabel('Note', { exact: true }).fill('Discussed dividends\nAction: send the draft accounts');
await card.getByRole('button', { name: 'Save note' }).click(); await page.waitForTimeout(1200);
check('a typed note is listed', await card.locator('.mn-item', { hasText: 'Discussed dividends' }).count() === 1);

// a text file and a photo
await card.locator('input[type=file]').setInputFiles([{ name: 'call notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Client wants to buy a van in March') }]);
await page.waitForTimeout(1500);
await card.locator('input[type=file]').setInputFiles([{ name: 'IMG_0042.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]) }]);
await page.waitForTimeout(1500);
const paths = await files();
const meetingDir = paths.find((p) => p.includes('/call notes.txt'))?.replace(/\/call notes\.txt$/, '') || '';
check('files are saved in the site library under client, year and meeting', /^@site\/Client meeting notes\/.+\/\d{4}\/\d{4}-\d{2}-\d{2} Year-end accounts review$/.test(meetingDir), meetingDir);
check('the photo is in the same folder', paths.includes(`${meetingDir}/IMG_0042.jpg`));
check('nothing went to OneDrive', !paths.some((p) => !p.startsWith('@site/') && /call notes|IMG_0042/.test(p)));
const txtItem = card.locator('.mn-item', { hasText: 'Client wants to buy a van' });
check('the text file is listed by its first line', await txtItem.count() === 1);
await txtItem.locator('.mn-toggle').click();
check('its text was read from the file and says so', await txtItem.getByText('Text from the file').count() === 1 && await txtItem.locator('.mn-text').innerText() === 'Client wants to buy a van in March');
const photo = card.locator('.mn-item', { hasText: 'IMG 0042' });
await photo.locator('.mn-toggle').click();
check('a photo has no text yet, and can have it typed', await photo.getByText(/No text yet: it's a photo/).count() === 1 && await photo.getByRole('button', { name: 'Type the text' }).count() === 1);
check('the original opens from SharePoint', /sharepoint\.com\/sites\/PracticePlanner\/Shared%20Documents\/Client%20meeting%20notes\//.test(await photo.locator('a', { hasText: 'IMG_0042.jpg' }).getAttribute('href') || ''));
const meetingKey = decodeURIComponent(page.url().split('/comms/meetings/')[1] || '');

// the notes inbox: add, then file into this meeting
await page.goto(url('#/comms/notes')); await page.waitForTimeout(1500);
check('the inbox starts empty', await page.getByText('Nothing waiting').count() === 1);
await page.locator('input[type=file]').setInputFiles([{ name: 'Samsung Notes 15 Dec.txt', mimeType: 'text/plain', buffer: Buffer.from('Pension contributions before April') }]);
await page.waitForTimeout(1500);
check('an added file waits in the inbox', await page.locator('.mn-item', { hasText: 'Pension contributions before April' }).count() === 1);
check('its file waits in the Inbox folder', (await files()).includes('@site/Client meeting notes/Inbox/Samsung Notes 15 Dec.txt'));
await page.getByRole('button', { name: 'File it…' }).click();
const fileTo = page.locator('.mn-fileto');
await fileTo.getByLabel('Client').selectOption(client.key);
check('the client\'s meetings are offered', await fileTo.getByLabel('Meeting').locator('option', { hasText: 'Year-end accounts review' }).count() === 1);
await fileTo.getByLabel('Meeting').selectOption(meetingKey);
await fileTo.getByRole('button', { name: 'File', exact: true }).click(); await page.waitForTimeout(2000);
check('filed notes leave the inbox', await page.getByText('Nothing waiting').count() === 1);
const after = await files();
check('its file moved into the meeting folder', after.includes(`${meetingDir}/Samsung Notes 15 Dec.txt`) && !after.includes('@site/Client meeting notes/Inbox/Samsung Notes 15 Dec.txt'));

await page.goto(url(`#/comms/meetings/${encodeURIComponent(meetingKey)}`)); await page.waitForTimeout(2000);
check('the filed note is on the meeting', await page.locator('section[aria-labelledby="mn-h"] .mn-item', { hasText: 'Pension contributions' }).count() === 1);
await page.locator('section[aria-labelledby="mn-h"] .mn-item', { hasText: 'Pension contributions' }).locator('.mn-toggle').click();
await page.getByRole('button', { name: 'Move to the inbox' }).click(); await page.waitForTimeout(1200);
check('a note can go back to the inbox', await page.locator('section[aria-labelledby="mn-h"] .mn-item', { hasText: 'Pension contributions' }).count() === 0);

await page.goto(url('#/comms/notes')); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'File it…' }).click();
await page.locator('.mn-fileto').getByLabel('Client').selectOption(client.key);
await page.locator('.mn-fileto').getByRole('button', { name: 'File', exact: true }).click(); await page.waitForTimeout(2500);
const newMeeting = await page.evaluate((k) => window.__fakeGraph.state.lists.find((x) => x.displayName === 'PP Meetings').items.map((i) => i.fields).filter((f) => f.ClientKey === k && f.Template === 'blank').length, client.key);
check('filing to "a new meeting" makes one', newMeeting === 1);

await page.goto(url('#/comms/meetings')); await page.waitForTimeout(1500);
check('the meetings list counts each meeting\'s notes', await page.locator('.comms-row', { hasText: 'Year-end accounts review' }).locator('.chip', { hasText: '3 notes' }).count() === 1);
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/meeting-notes.png` });
await page.goto(url(`#/comms/meetings/${encodeURIComponent(meetingKey)}`)); await page.waitForTimeout(2000);
await page.locator('section[aria-labelledby="mn-h"]').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${process.env.E2E_OUT || '/tmp'}/meeting-notes-card.png` });

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
