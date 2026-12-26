// Repeats the simultaneous join and compares every phone with the database.
import { chromium } from 'playwright-core'; import { createServer } from 'http'; import { readFileSync } from 'fs';
const T = { js: 'text/javascript', css: 'text/css', html: 'text/html' };
const srv = createServer((q, r) => { const f = q.url.slice(1) || 'index.html'; try { r.setHeader('content-type', T[f.split('.').pop()] || 'text/plain'); r.end(readFileSync(process.env.DEBUG_APP && f === 'app.js' ? 'test/.debug.js' : 'docs/' + f)); } catch { r.statusCode = 404; r.end(); } }).listen(4175);
const url = 'http://localhost:4175/', b = await chromium.launch({ channel: 'chrome' });
const Q = readFileSync('test/.xrace.js', 'utf8'); let bad = 0;
async function round(i) {
  const [A, B, C] = await Promise.all([0, 1, 2].map(async () => (await b.newContext()).newPage()));
  await A.goto(url); await A.click('[data-v=new]'); await A.fill('[name=name]', 'Ana'); await A.fill('[name=pin]', '1111'); await A.click('form .gold'); await A.waitForSelector('.seat');
  const code = new URL(A.url()).hash.slice(1), j = async (p, n) => { await p.goto(url + '#' + code); await p.fill('[name=name]', n); await p.fill('[name=pin]', '2222'); await p.click('form .gold'); };
  await Promise.all([j(B, 'Ben'), j(C, 'Cy')]); await A.waitForTimeout(5000);
  const see = await Promise.all([A, B, C].map((p) => p.evaluate(() => [...document.querySelectorAll('.nm')].map((x) => x.textContent).join() + '|' + document.querySelector('#toast').textContent)));
  if (see.every((s) => s.split(',').length === 3)) return;
  bad++; const p = await (await b.newContext()).newPage(); await p.goto(url); await p.addScriptTag({ content: Q, type: 'module' }); await p.evaluate(() => window.ready);
  const r = await p.evaluate((c) => q(c), code); for (const p of [B, C]) console.log(JSON.stringify(await p.evaluate(() => window.__l || null)));
  console.log(i, see, 'db v' + r.v, JSON.parse(r.s).players.map((x) => x.name).join());
}
for (let g = 0; g < 5; g++) await Promise.all([0, 1, 2, 3].map((k) => round(g * 4 + k).catch((e) => { bad++; console.log(e.message.slice(0, 200)); })));
console.log(bad, 'bad of 20'); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
