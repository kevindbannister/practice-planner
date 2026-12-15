// A company's directors and people link through to their own client pages when they have one.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs } = await boot({ width: 1440, height: 900 });

await page.goto(url('#/clients')); await page.waitForTimeout(2000);
const seeded = await page.evaluate(() => {
  const g = window.__fakeGraph;
  const list = (n) => g.state.lists.find((x) => x.displayName === n);
  const clients = list('PP Clients').items.map((i) => i.fields);
  const company = clients.find((c) => c.Kind === 'Ltd');
  const now = new Date().toISOString();
  const cl = list('PP Clients');
  const addClient = (Key, Title) => { const f = { Key, Title, Kind: 'Individual', Status: 'Active', Created: now, Modified: now }; cl.items.push({ id: String(cl.nextItem++), fields: f }); return f; };
  const linked = addClient('e2e-pc1', 'Petra Linkwood');
  const byName = addClient('e2e-pc2', 'Quentin Namesake');
  const words = String(byName.Title).trim().split(/\s+/);
  const off = list('PP CoSec Officers'); const psc = list('PP CoSec PSCs');
  const put = (l, f) => l.items.push({ id: String(l.nextItem++), fields: { ...f, ClientKey: company.Key, Status: 'current', Created: now, Modified: now } });
  put(off, { Key: 'e2e-o1', Kind: 'individual', Role: 'director', First: 'Someone', Last: 'Else', PersonClientKey: linked.Key });
  put(off, { Key: 'e2e-o2', Kind: 'individual', Role: 'secretary', Title: 'Mx', First: words.slice(0, -1).join(' '), Last: words[words.length - 1].toUpperCase() });
  put(off, { Key: 'e2e-o3', Kind: 'individual', Role: 'director', First: 'Nobody', Last: 'Known-Here' });
  put(psc, { Key: 'e2e-p1', Kind: 'individual', First: words.slice(0, -1).join(' '), Last: words[words.length - 1], Natures: 'ownership-of-shares-75-to-100-percent' });
  localStorage.setItem('pp.demo', JSON.stringify(g.state));
  return { company: company.Key, companyName: company.Title, linked: linked.Key, byName: byName.Key, byNameTitle: byName.Title };
});
await page.reload(); await page.waitForTimeout(2000);

// the overview's Linked strip
await page.goto(url(`#/clients/${seeded.company}`)); await page.waitForTimeout(2000);
const chip = (name) => page.locator('.co-strip a.co-link', { hasText: name });
check('a director linked in Co Sec opens their own page', (await chip('Someone Else').getAttribute('href')).endsWith(`/clients/${seeded.linked}`), await chip('Someone Else').getAttribute('href'));
check('someone with the same name as a client opens that client, with both roles', (await chip(seeded.byNameTitle.split(' ').pop().toUpperCase()).first().getAttribute('href')).endsWith(`/clients/${seeded.byName}`) && /Secretary, PSC/.test(await chip(seeded.byNameTitle.split(' ').pop().toUpperCase()).first().innerText()));
check('someone with no client page stays on this client', (await chip('Nobody').getAttribute('href')).includes(`/clients/${seeded.company}`));
await chip('Someone Else').click(); await page.waitForTimeout(1500);
check('clicking goes to their page', page.url().includes(`/clients/${seeded.linked}`), page.url());

// the Directors and people card
await page.goto(url(`#/clients/${seeded.company}/details`)); await page.waitForTimeout(2000);
const card = page.locator('section[aria-labelledby="ppl-h"]');
if (await card.count()) {
  check('the people card links the director and the PSC', await card.locator(`a[href$="/clients/${seeded.linked}"]`).count() === 1 && await card.locator(`a[href$="/clients/${seeded.byName}"]`).count() === 2);
  check('someone without a client page is plain text', await card.locator('a', { hasText: 'Nobody' }).count() === 0 && await card.getByText(/Nobody Known-Here/).count() === 1);
} else check('the people card is on the details page', false, page.url());

check('no page errors', errs.length === 0, errs.join(' | '));
console.log(results.join('\n'));
await b.close();
