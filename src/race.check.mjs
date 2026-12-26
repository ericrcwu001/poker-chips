// Live check of the database rules: node src/race.check.mjs
import { init } from '@instantdb/core';
import { readFileSync } from 'fs';
const appId = readFileSync('src/config.js', 'utf8').match(/'([0-9a-f-]{36})'/)[1];
const id = crypto.randomUUID(), code = 'TEST' + id.slice(0, 6);
const db = init({ appId });
const w = (v, s, c = code) => { const p = db.transact(db.tx.tables[id].ruleParams({ code: c }).update({ v, s, code })); return p.then((r) => 'ok ' + r.status, (e) => 'rejected ' + (e.body?.message || e.message)); };
const q = (c) => db.queryOnce({ tables: { $: { where: { id } } } }, { ruleParams: { code: c } }).then((r) => r.data.tables.map((t) => [t.v, t.s]), (e) => 'err ' + e.message);
console.log('create', await w(1, 'first'));
console.log('read right code', await q(code), '| wrong code', await q('nope'));
console.log('race', await Promise.all([w(2, 'A'), w(2, 'B'), w(2, 'C')]));
console.log('after race', await q(code));
console.log('stale', await w(2, 'old'), '| skip', await w(9, 'skip'), '| wrong code', await w(3, 'x', 'nope'));
console.log('next', await w(3, 'D'), await q(code));
console.log('list all', await db.queryOnce({ tables: {} }).then((r) => r.data.tables.length, (e) => e.message));
console.log('new attr', await db.transact(db.tx.tables[id].ruleParams({ code }).update({ junk: 1 })).then(() => 'ok', (e) => 'rejected'));
process.exit(0);
