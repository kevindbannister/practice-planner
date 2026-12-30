// The client's menu down the left: only its pages scroll, so "All clients" and the client's name stay in view, also in Work mode
// (where the client bar sits across the top) and when the menu is longer than the window.
import { boot, url } from '../harness.mjs';
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` — ${x}` : ''}`);
const { b, page, errs, base } = await boot({ width: 1440, height: 760 });
await page.goto(url('#/home')); await page.waitForTimeout(1500);
await page.evaluate(() => localStorage.setItem('pp.rail', '1')); await page.reload(); await page.waitForTimeout(2500);
const k = await page.evaluate(() => Object.values(window.__fakeGraph.state.lists).find((l) => l.displayName === 'PP Clients').items.map((i) => i.fields).find((x) => x.Kind === 'Ltd').Key);
// into Work mode (opening a company in Co Sec does that), then the client page
await page.goto(url(`#/cosec/company/${k}`)); await page.waitForTimeout(2000);
await page.goto(url(`#/clients/${k}/overview`)); await page.waitForTimeout(2500);
const look = () => page.evaluate(() => {
  const bar = document.querySelector('.work-strip > .work-client'); const back = document.querySelector('.cm-back'); const head = document.querySelector('.cm-head'); const sc = document.querySelector('.cm-scroll');
  return { bar: bar ? Math.round(bar.getBoundingClientRect().bottom) : 0, back: Math.round(back.getBoundingClientRect().top), head: Math.round(head.getBoundingClientRect().top), scrolls: sc.scrollHeight > sc.clientHeight, st: sc.scrollTop };
});
let l = await look();
check('in Work mode the client bar is there', l.bar > 0);
check('"All clients" starts below it', l.back >= l.bar, JSON.stringify(l));
check('on a short window the pages list scrolls on its own', l.scrolls, JSON.stringify(l));
// the last page in the menu: clicking it scrolls the list, not the top
await page.locator('.cm-scroll a').last().click(); await page.waitForTimeout(1800);
l = await look();
check('after opening the last page, "All clients" is still below the bar', l.back >= l.bar, JSON.stringify(l));
check('… and the client\'s name too', l.head >= l.bar, JSON.stringify(l));
await page.locator('.cm-scroll').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await page.waitForTimeout(400);
l = await look();
check('scrolled to the bottom of the list, the top stays put', l.st > 0 && l.back >= l.bar, JSON.stringify(l));
await page.screenshot({ path: `${base}/client-menu-top.png` });
check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
console.log(results.join('\n')); await b.close();
