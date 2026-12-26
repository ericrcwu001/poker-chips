// node test/e2e.mjs [url]
// Three phones play real hands against the live database.
import { chromium } from 'playwright-core';
import { createServer } from 'http';
import { readFileSync } from 'fs';

const shots = process.env.SHOTS;
let url = process.argv[2], srv;
const TYPES = { js: 'text/javascript', css: 'text/css', html: 'text/html' };
if (!url) {
  srv = createServer((q, r) => {
    const f = q.url.split('?')[0].slice(1) || 'index.html';
    try { r.setHeader('content-type', TYPES[f.split('.').pop()] || 'text/plain'); r.end(readFileSync('docs/' + f)); } catch { r.statusCode = 404; r.end(); }
  }).listen(4173);
  url = 'http://localhost:4173/';
}
const b = await chromium.launch({ channel: 'chrome' });
let bad = 0;
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) bad++; };
const phone = async (n) => {
  const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true });
  const p = await c.newPage();
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => ok(false, `${n} page error ${e.message}`));
  p.on('dialog', (d) => d.accept());
  return p;
};
const tap = (p, t) => p.getByRole('button', { name: t }).first().click();
const menu = async (p, t) => { await p.click('[data-a=menu]'); await p.locator('#dlg').getByRole('button', { name: t }).first().click(); };
const snap = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
const pot = (p, n) => p.waitForFunction((n) => document.querySelector('#pot')?.textContent === n, n)
  .then(() => ok(true, `pot ${n}`), async () => ok(false, `pot wanted ${n} got ${await p.textContent('#pot')}`));

async function game() {
  const [A, B, C] = await Promise.all(['A', 'B', 'C'].map(phone));
  await A.goto(url); await snap(A, '1-home');
  await tap(A, 'Start a table'); await A.fill('[name=name]', 'Ana'); await A.fill('[name=pin]', '1111'); await snap(A, '2-create');
  await tap(A, 'Start table'); await A.waitForSelector('.seat');
  const code = new URL(A.url()).hash.slice(1);
  const join = async (p, n, pin) => { await p.goto(url + '#' + code); await p.fill('[name=name]', n); await p.fill('[name=pin]', pin); await tap(p, 'Take a seat'); };
  await Promise.all([join(B, 'Ben', '2222'), join(C, 'Cy', '3333')]);
  for (const p of [A, B, C]) await p.waitForFunction(() => document.querySelectorAll('.seat').length === 3);
  ok(true, 'two phones joined at the same instant, all three see 3 seats');
  const names = await A.$$eval('.nm', (e) => e.map((x) => x.textContent));
  const second = names[1].startsWith('Ben') ? B : C, third = second === B ? C : B;

  await menu(A, 'Players and seats'); await snap(A, '3-seats'); await tap(A, 'Close');
  await A.click('[data-a=invite]'); await A.waitForSelector('.qr svg'); await snap(A, '4-invite'); await tap(A, 'Close');

  await tap(A, 'Start first hand'); await pot(B, '15'); await snap(B, '5-waiting');
  await tap(A, 'Raise'); await A.click('[aria-label="Add 25"]'); await snap(A, '6-raise'); await A.click('#go'); await pot(C, '60');
  await tap(second, 'Call'); await pot(A, '100'); await tap(third, 'Call'); await pot(A, '135');
  ok((await A.textContent('.cue')).includes('flop'), 'cue says deal the flop');
  await tap(second, 'Bet'); await tap(second, 'All in'); await second.click('#go'); await pot(A, '1,090');
  await tap(third, 'Fold'); await A.waitForSelector('[data-a=call]'); await snap(A, '7-facing-allin'); await tap(A, 'All in');
  await A.waitForSelector('[data-a=pick]'); await snap(A, '8-award');
  await A.locator('[data-a=pick]', { hasText: 'Ana' }).click(); await tap(A, 'Pay the pot'); await A.waitForFunction(() => document.querySelector('.mine b').textContent === '2,045'); await B.getByRole('button', { name: 'Start next hand' }).waitFor();
  ok((await A.textContent('.mine b')) === '2,045', 'winner has 2,045');

  await menu(A, 'Standings'); await snap(A, '9-settle'); ok((await A.textContent('#dlg')).includes('$20.00'), 'settle up shows $20.00 owed'); await tap(A, 'Close');
  await menu(A, 'Undo'); await A.waitForSelector('[data-a=pick]'); ok(true, 'undo reopens the pot');
  await A.locator('[data-a=pick]', { hasText: 'Ana' }).click(); await tap(A, 'Pay the pot'); await A.waitForFunction(() => document.querySelector('.mine b').textContent === '2,045'); await B.getByRole('button', { name: 'Start next hand' }).waitFor();

  await menu(A, 'Bank');
  const v = await A.$eval('[data-f=buyin] select', (s) => [...s.options].find((o) => o.text.includes('(0)')).value);
  await A.selectOption('[data-f=buyin] select', v); await tap(A, 'Add chips');
  await second.waitForFunction(() => document.querySelector('.mine b').textContent === '1,000');
  ok(true, 'rebuy arrives on the other phone'); await snap(A, '10-bank'); await tap(A, 'Close');

  const N = await phone('N'); await join(N, 'ben', '9999');
  await N.waitForFunction(() => document.querySelector('#toast').textContent.includes('PIN')); ok(!(await N.$('.dock')), 'wrong PIN refused');
  await N.fill('[name=pin]', '2222'); await tap(N, 'Take a seat'); await N.waitForSelector('.dock');
  ok((await N.$$('.seat')).length === 3, 'right PIN gets the same seat back');

  await Promise.all([tap(A, 'Start next hand'), tap(B, 'Start next hand')]); await pot(C, '15');
  ok((await C.$$('.seat.turn')).length === 1, 'two phones pressed deal, one hand dealt');
  await B.reload(); await B.waitForSelector('.dock'); ok(true, 'refresh keeps the seat');
  ok(await A.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
}

await game().catch(async (e) => {
    ok(false, e.stack.slice(0, 900)); for (const c of b.contexts()) for (const p of c.pages()) console.log(await p.evaluate(() => [document.querySelectorAll('.seat').length, document.querySelector('#toast').textContent, document.querySelector('.cue')?.textContent]));
    let i = 0; if (shots) for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/fail-${i++}.png` });
  });
await b.close(); srv?.close();
console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
process.exit(bad ? 1 : 0);
