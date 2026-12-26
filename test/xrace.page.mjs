import { db, latest, add, top } from '../src/db.js';
const msg = (e) => 'rejected: ' + (e.body?.message || e.message);
window.ready = new Promise((r) => db.subscribeConnectionStatus((s) => s === 'authenticated' && r()));
window.w = (code, v, s) => add(code, v, s).then((r) => r.status, msg);
window.q = (code, as = code) => db.queryOnce(latest(code), { ruleParams: { code: as } }).then((r) => top(r.data.versions) ?? null);
window.tamper = async (code) => { const r = await q(code), t = db.tx.versions[r.id].ruleParams({ code }); return { edit: await db.transact(t.update({ s: 'x' })).then(() => 'ALLOWED', () => 'refused'), del: await db.transact(t.delete()).then(() => 'ALLOWED', () => 'refused'), junk: await db.transact(t.update({ junk: 1 })).then(() => 'ALLOWED', () => 'refused') }; };
window.all = () => db.queryOnce({ versions: {} }).then((r) => r.data.versions.length, (e) => e.message);
