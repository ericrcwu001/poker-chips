// Races writes from separate connections. Exactly one per round should be accepted.
import { chromium } from 'playwright-core';
import { createServer } from 'http';
import { readFileSync } from 'fs';
const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<p>x'); }).listen(4174);
const b = await chromium.launch({ channel: 'chrome' });
const ps = await Promise.all([0, 1, 2].map(async () => { const p = await (await b.newContext()).newPage(); await p.goto('http://localhost:4174/'); await p.addScriptTag({ content: readFileSync('test/.xrace.js', 'utf8'), type: 'module' }); await p.evaluate(() => window.ready); return p; }));
const tally = {}, wrong = []; let why;
for (let i = 0; i < 12; i++) {
  const code = 'T' + crypto.randomUUID(); await ps[0].evaluate((c) => w(c, 1, 'base'), code);
  const r = await Promise.all(ps.map((p, k) => p.evaluate(([c, k]) => w(c, 2, 'phone' + k), [code, k])));
  const won = r.flatMap((x, k) => (x.startsWith('rejected') ? [] : [k])); why = r.find((x) => x.startsWith('rejected'));
  tally[won.length] = (tally[won.length] || 0) + 1;
  let got; for (let t = 0; t < 10 && got?.v !== 2; t++) got = await ps[2].evaluate((c) => q(c), code);
  if (won.length !== 1 || got?.s !== 'phone' + won[0]) wrong.push([r, got]);
  if (i === 11) console.log({ stranger: await ps[1].evaluate((c) => q(c, 'nope'), code), listAll: await ps[1].evaluate(() => all()), ...(await ps[1].evaluate((c) => tamper(c), code)) });
}
console.log('reason', why, '| wrong rounds', JSON.stringify(wrong));
console.log('accepted writes per round -> rounds', tally);
await b.close(); srv.close(); process.exit(wrong.length ? 1 : 0);
