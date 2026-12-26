// Pure poker chip logic. apply(state, action) returns a new state or throws an Error with a readable message.
const clone = (x) => JSON.parse(JSON.stringify(x));
const fail = (m) => { throw new Error(m); };
const HIST = 8, LOG = 60;
export const STREETS = ['Pre-flop', 'Flop', 'Turn', 'River'];
export const idle = (s) => s.phase === 'lobby' || s.phase === 'done';
export const get = (s, id) => s.players.find((p) => p.id === id);
export const potTotal = (s) => s.players.reduce((n, p) => n + p.put, 0);
const live = (s) => s.players.filter((p) => p.inHand && !p.folded);
const fmt = (n) => n.toLocaleString('en-US');
const int = (n, min, what) => (Number.isSafeInteger(n) && n >= min && n <= 1e9 ? n : fail(`${what} must be a whole number, ${min} or more`));

export function newTable({ code, name, sb, bb, ante = 0, stack, value = 0, host }) {
  const s = { code, name: String(name).trim().slice(0, 30) || 'Home game', hostId: host.id, players: [], phase: 'lobby', street: 0, button: null, sbId: null, bbId: null, turn: null, cur: 0, minRaise: 0, hand: 0, pots: [], result: [], log: [], hist: [] };
  settings(s, { sb, bb, ante, stack, value });
  addPlayer(s, host);
  return s;
}
function settings(s, { sb, bb, ante, stack, value }) {
  int(sb, 1, 'Small blind'); int(bb, 1, 'Big blind'); int(ante, 0, 'Ante'); int(stack, 1, 'Buy-in chips');
  if (sb > bb) fail('Small blind is bigger than the big blind');
  if (!(value >= 0 && value <= 1e6)) fail('Buy-in cash value is not valid');
  Object.assign(s, { sb, bb, ante, stack, value });
}
function addPlayer(s, { id, name, pin = null }) {
  name = String(name).trim().slice(0, 16);
  if (!name) fail('Enter a name');
  if (s.players.length >= 12) fail('This table is full (12 players)');
  if (s.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) fail('That name is taken');
  s.players.push({ id, name, pin, stack: s.stack, buyin: s.stack, out: false, bet: 0, put: 0, inHand: false, folded: false, at: null });
  log(s, `${name} sat down with ${fmt(s.stack)}`);
}
function log(s, t) { s.log.push(t); if (s.log.length > LOG) s.log.shift(); }

const KEYS = ['phase', 'street', 'button', 'sbId', 'bbId', 'turn', 'cur', 'minRaise', 'hand', 'pots', 'result', 'sb', 'bb', 'ante', 'stack', 'value'];
const PKEYS = ['id', 'stack', 'buyin', 'out', 'bet', 'put', 'inHand', 'folded', 'at'];
const pick = (o, ks) => Object.fromEntries(ks.map((k) => [k, o[k]]));
function snap(s, by) {
  s.hist.push(clone({ by, g: pick(s, KEYS), p: s.players.map((p) => pick(p, PKEYS)) }));
  if (s.hist.length > HIST) s.hist.shift();
}
// first player after `id` in seat order that satisfies f (checks `id` itself last)
function after(s, id, f) {
  const n = s.players.length, i = s.players.findIndex((p) => p.id === id);
  for (let k = 1; k <= n; k++) { const p = s.players[(i + k + n) % n]; if (f(p)) return p; }
  return null;
}
const pay = (p, n) => { n = Math.min(n, p.stack); p.stack -= n; p.put += n; return n; };
const bet = (p, n) => { p.bet += pay(p, n); };

function deal(s) {
  const ok = (p) => !p.out && p.stack > 0;
  const n = s.players.filter(ok).length;
  if (n < 2) fail('You need two players with chips to deal');
  const cur = s.button && get(s, s.button);
  const btn = s.hand === 0 && cur && ok(cur) ? cur : after(s, s.button, ok);
  s.button = btn.id; s.hand++;
  for (const p of s.players) Object.assign(p, { bet: 0, put: 0, inHand: ok(p), folded: false, at: null });
  const inn = (p) => p.inHand;
  const sb = n === 2 ? btn : after(s, btn.id, inn), bb = after(s, sb.id, inn);
  if (s.ante) for (const p of s.players) if (p.inHand) pay(p, s.ante);
  bet(sb, s.sb); bet(bb, s.bb);
  Object.assign(s, { sbId: sb.id, bbId: bb.id, phase: 'bet', street: 0, cur: s.bb, minRaise: s.bb, pots: [], result: [] });
  log(s, `Hand ${s.hand}. ${btn.name} has the button`);
  advance(s, bb.id);
}
function needs(s, p) {
  if (!p.inHand || p.folded || p.stack === 0) return false;
  const others = live(s).filter((q) => q !== p);
  // everyone else is all-in and already covered: nothing left to decide
  if (others.every((q) => q.stack === 0) && p.bet >= Math.max(0, ...others.map((q) => q.bet))) return false;
  return p.at === null || p.bet < s.cur;
}
function advance(s, from) {
  if (live(s).length === 1) { refund(s); return finish(s); }
  let next = after(s, from, (p) => needs(s, p));
  while (!next) {
    refund(s);
    if (s.street === 3 || live(s).filter((p) => p.stack > 0).length <= 1) return finish(s);
    s.street++; s.cur = 0; s.minRaise = s.bb;
    for (const p of s.players) { p.bet = 0; p.at = null; }
    next = after(s, s.button, (p) => needs(s, p));
  }
  s.turn = next.id;
}
// the part of the biggest bet nobody matched goes back to its owner
function refund(s) {
  const o = [...s.players].sort((a, b) => b.bet - a.bet), d = o[0].bet - o[1].bet;
  if (d > 0) { o[0].bet -= d; o[0].put -= d; o[0].stack += d; }
}
export function calcPots(s) {
  const l = live(s), levels = [...new Set(l.map((p) => p.put))].filter(Boolean).sort((a, b) => a - b), pots = [];
  let prev = 0;
  for (const lv of levels) {
    const amt = s.players.reduce((n, p) => n + Math.max(0, Math.min(p.put, lv) - prev), 0);
    pots.push({ amt, elig: l.filter((p) => p.put >= lv).map((p) => p.id) }); prev = lv;
  }
  const extra = potTotal(s) - pots.reduce((n, p) => n + p.amt, 0);
  if (extra > 0 && pots.length) pots[pots.length - 1].amt += extra;
  return pots;
}
function finish(s) {
  s.turn = null; s.pots = calcPots(s);
  if (s.pots.every((p) => p.elig.length === 1)) return payout(s, s.pots.map((p) => p.elig));
  s.phase = 'show';
}
function payout(s, winners) {
  const won = {};
  s.pots.forEach((pot, i) => {
    const w = [...new Set(pot.elig.length === 1 ? pot.elig : winners?.[i] ?? [])];
    if (!w.length || w.some((id) => !pot.elig.includes(id))) fail('Pick a winner for every pot');
    const share = Math.floor(pot.amt / w.length); let odd = pot.amt % w.length;
    let id = s.button;
    for (let k = 0; k < w.length; k++) { // odd chips go left of the button first
      const p = after(s, id, (q) => w.includes(q.id)); id = p.id;
      const n = share + (odd-- > 0 ? 1 : 0); p.stack += n; won[p.id] = (won[p.id] || 0) + n;
    }
  });
  s.result = Object.entries(won).map(([id, amt]) => ({ id, amt }));
  for (const r of s.result) log(s, `${get(s, r.id).name} won ${fmt(r.amt)}`);
  for (const p of s.players) Object.assign(p, { bet: 0, put: 0, inHand: false, folded: false, at: null });
  Object.assign(s, { phase: 'done', turn: null, cur: 0, pots: [] });
}

// what the player on turn may do
export function options(s, id) {
  const p = get(s, id);
  if (s.phase !== 'bet' || s.turn !== id || !p) return null;
  const toCall = Math.min(p.stack, Math.max(0, s.cur - p.bet)), max = p.bet + p.stack;
  const rivals = live(s).some((q) => q !== p && q.stack > 0);
  const open = p.at === null || s.cur - p.at >= s.minRaise; // a short all-in does not reopen betting
  const canRaise = rivals && open && max > s.cur;
  return { toCall, canRaise, min: Math.min(max, s.cur + s.minRaise), max, potSize: s.cur + potTotal(s) + toCall };
}

export function apply(state, a) {
  const s = clone(state), by = a.by, host = by === s.hostId;
  const p = a.p ? get(s, a.p) : null;
  const needHost = () => host || fail('Only the host can do that');
  const needIdle = () => idle(s) || fail('Finish this hand first');
  if (a.t !== 'join' && !get(s, by)) fail('Take a seat first');
  if (a.p && !p) fail('That player has left the table');
  switch (a.t) {
    case 'join': {
      const ex = s.players.find((q) => q.name.toLowerCase() === String(a.name).trim().toLowerCase());
      if (!ex) addPlayer(s, a);
      else if (ex.pin === null) ex.pin = a.pin;
      else if (ex.pin !== a.pin) fail('That name is taken, or the PIN is wrong');
      return s;
    }
    case 'add': needHost(); addPlayer(s, { id: a.id, name: a.name }); return s;
    case 'takehost': s.hostId = by; log(s, `${get(s, by).name} is now the host`); return s;
    case 'move': {
      needHost(); needIdle();
      const i = s.players.indexOf(p), j = (i + a.d + s.players.length) % s.players.length;
      [s.players[i], s.players[j]] = [s.players[j], s.players[i]];
      return s;
    }
    case 'remove': {
      needHost(); needIdle();
      if (p.id === s.hostId) fail('The host cannot be removed');
      if (p.stack !== p.buyin) fail(`${p.name} is up or down chips, so sit them out instead. That keeps the settle-up right`);
      if (s.button === p.id) { const n = s.players.length; s.button = s.players[(s.players.indexOf(p) + n - 1) % n].id; }
      s.players = s.players.filter((q) => q !== p); s.hist = [];
      s.result = s.result.filter((r) => r.id !== p.id);
      log(s, `${p.name} left the table`); return s;
    }
    case 'undo': {
      const h = s.hist[s.hist.length - 1] || fail('Nothing to undo');
      if (!host && h.by !== by) fail('Only the host can undo someone else');
      s.hist.pop(); Object.assign(s, h.g);
      for (const o of h.p) { const q = get(s, o.id); if (q) Object.assign(q, o); }
      log(s, `${get(s, by).name} undid the last step`); return s;
    }
  }
  snap(s, by);
  switch (a.t) {
    case 'deal': needIdle(); if (a.hand !== s.hand) fail('Already dealt'); deal(s); break;
    case 'button': needHost(); needIdle(); s.button = p.id; s.hand === 0 || fail('The button moves by itself after the first hand'); break;
    case 'settings': needHost(); needIdle(); settings(s, a); log(s, `Blinds are ${fmt(s.sb)}/${fmt(s.bb)}`); break;
    case 'out': if (by !== p.id) needHost(); p.out = !!a.v; log(s, `${p.name} ${p.out ? 'is sitting out' : 'is back in'}`); break;
    case 'buyin': {
      needHost(); int(Math.abs(a.n), 1, 'Chips');
      if (p.inHand && !p.folded) fail(`${p.name} is still in this hand`);
      if (p.stack + a.n < 0 || p.buyin + a.n < 0) fail(`${p.name} does not have that many chips to return`);
      p.stack += a.n; p.buyin += a.n;
      log(s, a.n > 0 ? `${p.name} bought ${fmt(a.n)}` : `${p.name} returned ${fmt(-a.n)}`); break;
    }
    case 'give': {
      if (by !== p.id) needHost(); needIdle(); int(a.n, 1, 'Chips');
      const to = get(s, a.to); if (!to || to === p) fail('Pick who gets the chips');
      if (a.n > p.stack) fail(`${p.name} only has ${fmt(p.stack)}`);
      p.stack -= a.n; to.stack += a.n; log(s, `${p.name} gave ${to.name} ${fmt(a.n)}`); break;
    }
    case 'fold': case 'call': case 'raise': {
      if (by !== p.id) needHost();
      const o = options(s, p.id); if (!o || a.hand !== s.hand || a.street !== s.street || a.cur !== s.cur) fail('The action has moved on');
      if (a.t === 'fold') { p.folded = true; log(s, `${p.name} folded`); }
      else if (a.t === 'call') { bet(p, o.toCall); log(s, o.toCall ? `${p.name} called ${fmt(o.toCall)}${p.stack ? '' : ', all in'}` : `${p.name} checked`); }
      else {
        int(a.to, 1, 'Bet');
        if (!o.canRaise) fail('You can only call or fold here');
        if (a.to > o.max) fail('Not enough chips');
        if (a.to < o.min || a.to <= s.cur) fail(`The minimum is ${fmt(o.min)}`);
        const was = s.cur; bet(p, a.to - p.bet);
        s.minRaise = Math.max(s.minRaise, a.to - was); s.cur = a.to;
        log(s, `${p.name} ${was ? 'raised to' : 'bet'} ${fmt(a.to)}${p.stack ? '' : ', all in'}`);
      }
      p.at = s.cur; advance(s, p.id); break;
    }
    case 'award': if (s.phase !== 'show' || a.hand !== s.hand) fail('That pot was already paid'); payout(s, a.winners); break;
    default: fail('Unknown action');
  }
  return s;
}

export function settle(s) {
  const net = s.players.map((p) => ({ id: p.id, n: p.stack - p.buyin }));
  const win = net.filter((x) => x.n > 0).map((x) => ({ ...x })), lose = net.filter((x) => x.n < 0).map((x) => ({ id: x.id, n: -x.n })), pays = [];
  while (win.length && lose.length) {
    win.sort((a, b) => b.n - a.n); lose.sort((a, b) => b.n - a.n);
    const n = Math.min(win[0].n, lose[0].n); pays.push({ from: lose[0].id, to: win[0].id, n });
    win[0].n -= n; lose[0].n -= n; if (!win[0].n) win.shift(); if (!lose[0].n) lose.shift();
  }
  return { net, pays };
}
