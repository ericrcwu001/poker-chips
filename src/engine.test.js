import { test, expect } from 'bun:test';
import { newTable, apply, options, potTotal, idle, settle, get } from './engine.js';
const mk = (stacks, o = {}) => {
  let s = newTable({ code: 'T', name: 't', sb: 5, bb: 10, stack: 1000, host: { id: 'a', name: 'a', pin: 'x' }, ...o });
  stacks.slice(1).forEach((_, i) => { const id = 'bcdefghijk'[i]; s = apply(s, { t: 'join', by: id, id, name: id, pin: id }); });
  stacks.forEach((n, i) => { s.players[i].stack = s.players[i].buyin = n; });
  return s;
};
const deal = (s) => apply(s, { t: 'deal', by: 'a', hand: s.hand });
const act = (s, id, t, to) => apply(s, { t, by: id, p: id, to, hand: s.hand, street: s.street, cur: s.cur });
const st = (s) => s.players.map((p) => p.stack);
const sum = (s) => s.players.reduce((n, p) => n + p.stack, 0) + (idle(s) ? 0 : potTotal(s));

test('three handed blinds, BB option, street order', () => {
  let s = deal(mk([1000, 1000, 1000]));
  expect(st(s)).toEqual([1000, 995, 990]); expect(s.turn).toBe('a');
  s = act(s, 'a', 'call'); s = act(s, 'b', 'call');
  expect(s.turn).toBe('c'); expect(options(s, 'c').toCall).toBe(0); expect(options(s, 'c').min).toBe(20);
  s = act(s, 'c', 'call'); expect(s.street).toBe(1); expect(s.turn).toBe('b');
});
test('heads up: button is SB, acts first pre-flop and last after', () => {
  let s = deal(mk([100, 100])); expect(s.sbId).toBe('a'); expect(s.turn).toBe('a');
  s = act(act(s, 'a', 'call'), 'b', 'call'); expect(s.turn).toBe('b');
});
test('walk: BB wins the small blind, button moves', () => {
  let s = deal(mk([1000, 1000, 1000])); s = act(act(s, 'a', 'fold'), 'b', 'fold');
  expect(s.phase).toBe('done'); expect(st(s)).toEqual([1000, 995, 1005]);
  expect(deal(s).button).toBe('b');
});
test('side pots', () => {
  let s = deal(mk([100, 300, 500])); s = act(s, 'a', 'raise', 100); s = act(s, 'b', 'raise', 300); s = act(s, 'c', 'call');
  expect(s.phase).toBe('show'); expect(s.pots).toEqual([{ amt: 300, elig: ['a', 'b', 'c'] }, { amt: 400, elig: ['b', 'c'] }]);
  expect(() => apply(s, { t: 'award', by: 'a', hand: 1, winners: [['a'], ['a']] })).toThrow();
  s = apply(s, { t: 'award', by: 'b', hand: 1, winners: [['a'], ['b']] }); expect(st(s)).toEqual([300, 400, 200]);
});
test('unmatched bet returns', () => {
  let s = deal(mk([500, 100])); s = act(s, 'a', 'raise', 500); s = act(s, 'b', 'call');
  expect(st(s)).toEqual([400, 0]); expect(s.pots).toEqual([{ amt: 200, elig: ['a', 'b'] }]);
});
test('short BB: SB who already covers it does not have to act', () => {
  const s = deal(mk([500, 3])); expect(s.phase).toBe('show'); expect(s.pots[0].amt).toBe(6); expect(st(s)).toEqual([497, 0]);
});
test('min raise tracks last raise; short all-in does not reopen', () => {
  let s = deal(mk([1000, 1000, 130])); s = act(s, 'a', 'raise', 100);
  expect(options(s, 'b').min).toBe(190); s = act(s, 'b', 'call'); s = act(s, 'c', 'raise', 130);
  expect(options(s, 'a')).toMatchObject({ toCall: 30, canRaise: false });
  expect(() => act(s, 'a', 'raise', 300)).toThrow();
});
test('split pot odd chip goes left of button', () => {
  let s = deal(mk([1000, 1000, 1000])); s = act(s, 'a', 'call'); s = act(s, 'b', 'fold'); s = act(s, 'c', 'call');
  for (let i = 0; i < 3; i++) { s = act(s, 'c', 'call'); s = act(s, 'a', 'call'); }
  s = apply(s, { t: 'award', by: 'a', hand: 1, winners: [['a', 'c']] }); expect(st(s)).toEqual([1002, 995, 1003]);
});
test('antes', () => { let s = deal(mk([1000, 1000, 1000], { ante: 2 })); expect(potTotal(s)).toBe(21); s = act(act(s, 'a', 'fold'), 'b', 'fold'); expect(st(s)).toEqual([998, 993, 1009]); });
test('permissions, login, undo, bank', () => {
  let s = mk([1000, 1000, 1000]);
  expect(() => apply(s, { t: 'join', by: 'z', id: 'z', name: 'B', pin: 'no' })).toThrow('PIN');
  expect(apply(s, { t: 'join', by: 'z', id: 'z', name: 'B', pin: 'b' }).players.length).toBe(3);
  expect(() => apply(s, { t: 'buyin', by: 'b', p: 'b', n: 100 })).toThrow('host');
  s = deal(s); expect(() => act(s, 'b', 'call')).toThrow();
  const before = s; s = act(s, 'a', 'raise', 50);
  expect(() => apply(s, { t: 'undo', by: 'b' })).toThrow();
  s = apply(s, { t: 'join', by: 'd', id: 'd', name: 'd', pin: 'd' });
  s = apply(s, { t: 'undo', by: 'a' }); expect(st(s)).toEqual([...st(before), 1000]); expect(s.turn).toBe('a');
  expect(() => apply(s, { t: 'buyin', by: 'a', p: 'b', n: 100 })).toThrow('still in');
});
test('random games never create, lose or strand chips', () => {
  let seed = 7; const R = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let g = 0; g < 400; g++) {
    const n = 2 + R(7); let s = mk(Array.from({ length: n }, () => 1 + R(400)), { ante: R(3) }); const total = sum(s);
    for (let h = 0; h < 15; h++) {
      if (s.players.filter((p) => p.stack > 0).length < 2) break;
      s = deal(s); let k = 0;
      while (!idle(s)) {
        if (++k > 300) throw new Error('hand never ends');
        if (s.phase === 'show') s = apply(s, { t: 'award', by: 'a', hand: s.hand, winners: s.pots.map((p) => p.elig.filter((_, i) => i === 0 || R(3) === 0)) });
        else {
          const o = options(s, s.turn), r = R(10);
          if (r < 2) s = act(s, s.turn, 'fold');
          else if (r < 7 || !o.canRaise) s = act(s, s.turn, 'call');
          else s = act(s, s.turn, 'raise', r === 9 ? o.max : o.min + R(o.max - o.min + 1));
        }
        expect(sum(s)).toBe(total); expect(Math.min(...st(s))).toBeGreaterThanOrEqual(0);
      }
    }
    const { net, pays } = settle(s);
    for (const p of pays) { net.find((x) => x.id === p.from).n += p.n; net.find((x) => x.id === p.to).n -= p.n; }
    expect(net.every((x) => x.n === 0)).toBe(true);
  }
});
