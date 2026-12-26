import { init, id } from '@instantdb/core';
import { APP_ID } from './config.js';
export const db = init({ appId: APP_ID, devtool: false });
export const latest = (code) => ({ versions: { $: { where: { code }, order: { v: 'desc' }, limit: 3 } } }); // more than one, so a refused write of ours can't hide the real row

// The library shows our own writes before the server accepts them, and for a moment after it refuses them.
// A new move must never build on such a row, or it would erase the move that really won.
const pending = new Set(), refused = new Set();
export const isRefused = (r) => refused.has(r.id);
export const isSolid = (r) => !!r && !pending.has(r.id) && !refused.has(r.id);
export const top = (rows, ok = (r) => !isRefused(r)) => rows.filter(ok).sort((a, b) => b.v - a.v)[0];
const once = (q, code) => db.queryOnce(q, { ruleParams: { code } }).then((r) => top(r.data.versions, isSolid));
export const fetchLatest = (code) => once(latest(code), code);
export const fetchVersion = (code, v) => once({ versions: { $: { where: { key: `${code}:${v}` } } } }, code);
export async function add(code, v, s) {
  const rid = id(); pending.add(rid);
  let res;
  try { res = await db.transact(db.tx.versions[rid].ruleParams({ code }).update({ key: `${code}:${v}`, code, v, s })); } catch (e) { refused.add(rid); pending.delete(rid); throw e; }
  if (res.status !== 'synced') throw new Error('No connection. Reload the page and check the table');
  pending.delete(rid);
  return res;
}
