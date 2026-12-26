import qrcode from 'qrcode-generator';
import { db, latest, add, top, isSolid, fetchLatest, fetchVersion } from './db.js';
import { STREETS, newTable, apply, options, potTotal, calcPots, idle, settle, get } from './engine.js';

const $ = (q) => document.querySelector(q), app = $('#app'), dlg = $('#dlg');
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n0 = (n) => n.toLocaleString('en-US');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const pinHash = (code, name, pin) => sha(`${code}:${name.trim().toLowerCase()}:${pin}`);
const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');

let code = '', row = null, S = null, me = null, watching = false, unsub = null, online = false, everOnline = false, busy = false;
let tab = 'join', raising = false, amount = 0, turnKey = '', picks = {}, view = null, lastTurn = null;

let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); }
const say = (e) => toast(e?.message || String(e));
const parse = (r) => r && { id: r.id, v: r.v, s: JSON.parse(r.s) };
const limit = (p) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('No connection. Check your signal, then look at the table before trying again')), 9000))]);
// Only send while truly connected. Before that the library queues writes and reports success early.
const connected = async () => { for (let i = 0; i < 50 && !online; i++) await new Promise((r) => setTimeout(r, 100)); if (!online) throw new Error('No connection. Try again in a moment'); };
const write = async (v, s) => { await connected(); return limit(add(code, v, JSON.stringify(s))); };

// Apply an action to the newest state. If another phone got there first, the database rejects the write and we replay on top.
async function run(a) {
  if (busy) { // a quick tap right after another: wait for the first to save, but ignore an accidental double tap
    if (busy === a.t || !['fold', 'call', 'raise', 'award', 'deal'].includes(a.t)) return false;
    a = { by: me, ...a };
    for (let i = 0; i < 100 && busy; i++) await new Promise((r) => setTimeout(r, 50));
    if (busy) return false;
  }
  busy = a.t;
  try {
    let cur = row;
    for (let i = 0; i < 8; i++) {
      if (!isSolid(cur)) { await new Promise((r) => setTimeout(r, 80 * (i + 1))); cur = parse(await limit(fetchLatest(code))) ?? cur; continue; }
      if (a.v0 && a.v0 !== cur.v) throw new Error('The table just changed. Check it and try again');
      const next = apply(cur.s, { by: me, ...a });
      try { await write(cur.v + 1, next); return next; } catch (e) {
        if (/No connection/.test(e.message)) throw e;
        const won = parse(await limit(fetchVersion(code, cur.v + 1)));
        if (won) { cur = won; if (!isSolid(row)) { row = won; S = won.s; } } // else reads lag writes for a moment, so go round again
        else await new Promise((r) => setTimeout(r, 80 * (i + 1) + Math.random() * 100));
      }
    }
    throw new Error('The table is busy. Try again');
  } catch (e) { say(e); return false; } finally { busy = false; render(); }
}

async function open(c) {
  code = c.trim().toUpperCase();
  unsub?.(); row = S = null; watching = false; me = store.get('seat:' + code, null);
  history.replaceState(null, '', '#' + code); render();
  unsub = db.subscribeQuery(latest(code), (r) => {
    if (r.error) { toast('Could not load the table'); return; }
    if (!r.data) return;
    const best = top(r.data.versions);
    if (!best && r.data.versions.length) return;
    row = parse(best) ?? null; S = row?.s ?? null;
    if (S && me && !get(S, me) && Date.now() - satAt > 5000) me = null;
    if (S && me && !get(S, me)) return;
    render();
  }, { ruleParams: { code } });
}
function leave() { unsub?.(); unsub = null; code = ''; row = S = me = null; dlg.close(); history.replaceState(null, '', location.pathname); render(); }
let satAt = 0;
function sit(id, name) { me = id; satAt = Date.now(); store.set('seat:' + code, id); store.set('name', name); store.set('recent', [code, ...store.get('recent', []).filter((c) => c !== code)].slice(0, 4)); }

// ---------- views
const nameOf = (id) => esc(get(S, id)?.name ?? '?');
const field = (l, name, v = '', extra = '') => `<label>${l}<input name="${name}" value="${esc(v)}" ${extra}></label>`;
const NUM = 'type="number" inputmode="numeric" min="0" step="1" required';
const who = () => `<div class="two">${field('Your name', 'name', store.get('name', ''), 'maxlength="16" autocomplete="nickname" required')}${field('4-digit PIN', 'pin', '', 'type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required placeholder="Pick any"')}</div>`;

function home() {
  const rec = store.get('recent', []);
  return `<div class="home"><div><h1>Chip Rack</h1><p class="sub">You bring the cards. This is the chips.</p></div>
  <div class="tabs"><button data-a="tab" data-v="join" aria-pressed="${tab === 'join'}">Join a table</button><button data-a="tab" data-v="new" aria-pressed="${tab === 'new'}">Start a table</button></div>
  ${tab === 'join' ? `<section><form data-f="find">${field('Table code', 'code', '', 'class="code" maxlength="6" autocapitalize="characters" autocomplete="off" required')}<button class="gold">Find table</button></form>
  ${rec.length ? `<p class="dim">Your tables</p><div class="row">${rec.map((c) => `<button class="code" data-a="open" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}</section>`
    : `<form data-f="create">${field('Table name', 'table', 'Home game', 'maxlength="30" required')}${who()}
  <div class="two">${field('Small blind', 'sb', 5, NUM)}${field('Big blind', 'bb', 10, NUM)}${field('Chips per buy-in', 'stack', 1000, NUM)}${field('Buy-in in $ (0 for fun)', 'value', 20, 'type="number" inputmode="decimal" min="0" step="0.01" required')}</div>
  ${field('Ante per player', 'ante', 0, NUM)}<button class="gold">Start table</button></form>`}</div>`;
}
const joinView = () => `<div class="home"><div><h1>${esc(S.name)}</h1><p class="sub">Blinds ${n0(S.sb)}/${n0(S.bb)}. You sit down with ${n0(S.stack)} chips${S.value ? `, a $${S.value} buy-in` : ''}.</p></div>
  <form data-f="join">${who()}<button class="gold">Take a seat</button></form>
  <p class="dim">Already playing? Enter the same name and PIN to get your seat back on this phone.</p>
  <div class="row"><button class="grow" data-a="watch">Just watch</button><button class="grow" data-a="leave">Back</button></div></div>`;

const COLORS = [['#f4f1ea', '#111'], ['#d8433f', '#fff'], ['#2f68d8', '#fff'], ['#23834f', '#fff'], ['#17181c', '#fff'], ['#7b45bd', '#fff'], ['#e08a1e', '#111']];
const DENOMS = [1, 5, 25, 100, 500, 1000, 5000, 25000, 100000, 500000, 1000000, 5000000, 25000000, 100000000];
function denoms() { let i = DENOMS.findLastIndex((d) => d <= S.sb && S.sb % d === 0); return DENOMS.slice(i, i + 5).map((d, k) => ({ d, c: COLORS[(i + k) % COLORS.length] })); }
const short = (n) => n >= 1e6 ? n / 1e6 + 'M' : n >= 1e4 ? n / 1e3 + 'K' : n;
function piles(n) {
  let out = ''; for (const { d, c } of denoms().reverse()) { const k = Math.floor((d === denoms()[0].d ? n : n * .6) / d); n -= k * d; if (k) out += `<span class="pile" style="--c:${c[0]}">${'<i></i>'.repeat(Math.min(k, 6))}</span>`; }
  return `<span class="piles" aria-hidden="true">${out}</span>`;
}
function status(p) {
  if (S.phase === 'done') { const r = S.result.find((x) => x.id === p.id); if (r) return `<span class="up">Won ${n0(r.amt)}</span>`; }
  if (p.inHand) { if (p.folded) return 'Folded'; if (!p.stack) return 'All in'; if (S.turn === p.id) return 'To act'; if (S.phase === 'bet' && S.street === 0) { if (p.id === S.sbId) return 'Small blind'; if (p.id === S.bbId) return 'Big blind'; } return 'In'; }
  if (p.out) return 'Sitting out'; if (!p.stack) return 'Out of chips'; return idle(S) ? 'Ready' : 'Next hand';
}
function cue() {
  if (S.phase === 'lobby') return S.players.length < 2 ? 'Waiting for players' : 'Ready when you are';
  if (S.phase === 'done') return 'Shuffle up for the next hand';
  if (S.phase === 'show') return S.street < 3 ? 'All in. Deal out the board, then turn over the cards' : 'Show your cards';
  return ['Two cards each', 'Deal the flop, 3 cards', 'Deal the turn, 1 card', 'Deal the river, 1 card'][S.street];
}
function dock() {
  const mine = me && get(S, me), host = me === S.hostId;
  if (!mine) return '';
  let h = `<div class="mine"><span><span class="dim">Your chips</span><br><b class="num">${n0(mine.stack)}</b></span>${piles(mine.stack)}</div>`;
  if (idle(S)) {
    const ready = S.players.filter((p) => !p.out && p.stack > 0).length;
    if (mine.out) h += `<button class="wide" data-a="in">I'm back in</button>`;
    else if (!mine.stack) h += `<p class="dim">You're out of chips. ${host ? 'Rebuy from the Bank' : 'Ask the host for a rebuy'}.</p>`;
    h += `<button class="gold wide" data-a="deal" ${ready < 2 ? 'disabled' : ''}>${ready < 2 ? 'Need two players with chips' : S.hand ? 'Start next hand' : 'Start first hand'}</button>`;
  } else if (S.phase === 'show') {
    const pots = S.pots;
    h += `<div class="award">${pots.map((p, i) => p.elig.length < 2 ? '' : `<fieldset><legend>Who won ${pots.length > 1 ? (i ? `side pot ${i}` : 'the main pot') : 'the pot'}? <span class="num">${n0(p.amt)}</span></legend><div class="picks">${p.elig.map((id) => `<button data-a="pick" data-i="${i}" data-v="${id}" aria-pressed="${!!picks[i]?.includes(id)}">${nameOf(id)}</button>`).join('')}</div></fieldset>`).join('')}
    <p class="dim">Tap more than one to split.</p><button class="gold" data-a="award" ${pots.every((p, i) => p.elig.length < 2 || picks[i]?.length) ? '' : 'disabled'}>Pay ${pots.length > 1 ? 'the pots' : 'the pot'}</button></div>`;
  } else {
    const t = get(S, S.turn), my = t.id === me;
    if (!my && !(host && (t.pin === null || view === 'actfor'))) return h + `<div class="row"><p class="dim grow">Waiting on ${esc(t.name)}</p>${host ? `<button data-a="actfor">Act for ${esc(t.name)}</button>` : ''}</div>`;
    const o = options(S, t.id);
    if (!my) h = `<div class="mine"><span><span class="dim">Acting for ${esc(t.name)}</span><br><b class="num">${n0(t.stack)}</b></span>${piles(t.stack)}</div>`;
    if (raising && o.canRaise) {
      const clamp = (x) => Math.max(o.min, Math.min(o.max, x)), half = clamp(S.cur + Math.floor((potTotal(S) + o.toCall) / 2)), pot = clamp(o.potSize);
      h += `<div class="betline"><button data-a="amt" data-v="${o.min}">Clear</button><input id="amt" type="number" inputmode="numeric" aria-label="${S.cur ? 'Raise to' : 'Bet'}" value="${amount}"></div>
      <div class="chips">${denoms().map(({ d, c }) => `<button class="chip" style="--c:${c[0]};--t:${c[1]}" data-a="chip" data-v="${d}" aria-label="Add ${d}">${short(d)}</button>`).join('')}</div>
      <div class="quick"><button data-a="amt" data-v="${o.min}">Min</button><button data-a="amt" data-v="${half}">Half pot</button><button data-a="amt" data-v="${pot}">Pot</button><button data-a="amt" data-v="${o.max}">All in</button></div>
      <div class="two"><button data-a="noraise">Back</button><button class="gold" data-a="raise" id="go">${raiseText(o)}</button></div>`;
    } else {
      const allin = o.toCall === t.stack && o.toCall > 0;
      h += `<div class="acts"><button class="danger" data-a="fold">Fold</button><button class="gold" data-a="call">${o.toCall ? `${allin ? 'All in' : 'Call'}<br><span class="num">${n0(o.toCall)}</span>` : 'Check'}</button><button data-a="openraise" ${o.canRaise ? '' : 'disabled'}>${S.cur ? 'Raise' : 'Bet'}</button></div>`;
    }
  }
  return h;
}
const raiseText = (o) => amount >= o.max ? `All in, ${n0(o.max)}` : `${S.cur ? 'Raise to' : 'Bet'} ${n0(amount)}`;

function table() {
  const live = !idle(S), pots = live ? (S.phase === 'show' ? S.pots : S.street || S.players.some((p) => p.inHand && !p.stack) ? calcPots(S) : []) : [];
  const total = live ? potTotal(S) : 0;
  return `<header><div class="grow"><strong>${esc(S.name)}</strong><small>Blinds ${n0(S.sb)}/${n0(S.bb)}${S.ante ? `, ante ${n0(S.ante)}` : ''}</small></div><button data-a="invite" class="code">${esc(code)}</button><button data-a="menu">Menu</button></header>
  ${online || !everOnline ? '' : '<p class="warn">No connection. Reconnecting</p>'}
  <section class="pot"><div class="dim">${S.phase === 'bet' ? STREETS[S.street] : S.phase === 'show' ? 'Showdown' : S.hand ? `Hand ${S.hand} is over` : 'Pot'}</div>
  <div class="n" id="pot">${idle(S) && S.result.length ? n0(S.result.reduce((a, r) => a + r.amt, 0)) : n0(total)}</div>
  ${pots.length > 1 && S.phase === 'show' ? `<div class="side">${pots.map((p, i) => `${i ? `Side ${i}` : 'Main'} ${n0(p.amt)}`).join(', ')}</div>` : ''}
  <div class="cue">${idle(S) && S.result.length ? S.result.map((r) => `${nameOf(r.id)} won ${n0(r.amt)}`).join(', ') : cue()}</div></section>
  <ul class="seats">${S.players.map((p) => `<li class="seat ${S.turn === p.id ? 'turn' : ''} ${(p.inHand && p.folded) || (!p.inHand && (live || p.out)) ? 'off' : ''}"><span class="who"><span class="nm">${esc(p.name)}${p.id === me ? ' (you)' : ''}${S.button === p.id ? '<span class="d" title="Dealer button">D</span>' : ''}</span><span class="st">${status(p)}</span></span><span>${p.bet ? `<span class="betn num">${n0(p.bet)}</span>` : ''}</span><span class="stack num">${n0(p.stack)}</span></li>`).join('')}</ul>
  ${me ? `<div class="dock">${dock()}</div>` : `<p style="margin-top:14px"><button class="wide" data-a="unwatch">Take a seat</button></p>`}`;
}

function render() {
  if (S?.phase !== 'show') picks = {};
  const key = S ? `${S.hand}/${S.street}/${S.turn}/${S.cur}` : '';
  if (key !== turnKey) { turnKey = key; raising = false; if (view === 'actfor') view = null; }
  if (S && me && S.turn === me && lastTurn !== me) navigator.vibrate?.(120);
  lastTurn = S?.turn ?? null;
  document.title = S && me && S.turn === me ? 'Your turn' : 'Chip Rack';
  if (S && !me && !watching && app.querySelector('[data-f=join]')) return; // keep a half-filled join form
  const f = document.activeElement;
  if (app.contains(f) && f.id === 'amt' && raising) return; // don't wipe what someone is typing
  app.innerHTML = !code ? home() : !row ? `<div class="home"><h1>${everOnline && row === null && loaded() ? 'No table here' : 'Loading'}</h1><p class="sub">Table ${esc(code)}</p><button data-a="leave">Back</button></div>` : !me && !watching ? joinView() : table();
  if (dlg.open && dlg.dataset.k && S && !dlg.contains(document.activeElement?.closest?.('input,select'))) show(dlg.dataset.k, true);
}
let openedAt = 0; const loaded = () => Date.now() - openedAt > 4000;

// ---------- dialogs
const link = () => `${location.origin}${location.pathname}#${code}`;
const opts = (f = () => true) => S.players.filter(f).map((p) => `<option value="${p.id}">${esc(p.name)} (${n0(p.stack)})</option>`).join('');
const cash = (n) => S.value ? `$${(Math.abs(n) * S.value / S.stack).toFixed(2)}` : `${n0(Math.abs(n))} chips`;
const D = {
  invite() { const q = qrcode(0, 'M'); q.addData(link()); q.make(); return ['Invite', `<div class="qr">${q.createSvgTag({ scalable: true, margin: 0 })}</div><p style="text-align:center">Scan this, or enter code <span class="code">${esc(code)}</span></p><button class="gold" data-a="share">Share link</button>`]; },
  menu() {
    const h = me === S.hostId, u = S.hist.at(-1), mine = me && get(S, me);
    return ['Menu', `<div class="menu">${me ? `<button data-a="undo" ${u && (h || u.by === me) ? '' : 'disabled'}>Undo last step</button>` : ''}<button data-a="dlg" data-v="settle">Standings and settle up</button>${me ? '<button data-a="dlg" data-v="bank">Bank: rebuys and transfers</button>' : ''}${h ? '<button data-a="dlg" data-v="seats">Players and seats</button><button data-a="dlg" data-v="blinds">Blinds and buy-in</button>' : ''}<button data-a="dlg" data-v="log">Hand history</button><button data-a="dlg" data-v="ranks">Hand rankings</button>${mine ? `<button data-a="out" data-v="${mine.out ? '' : 1}">${mine.out ? "I'm back in" : 'Sit out from the next hand'}</button>` : ''}${me && !h ? '<button data-a="host">Take over as host</button>' : ''}<button data-a="leave">Go to home screen</button></div><p class="dim">Host: ${nameOf(S.hostId)}</p>`];
  },
  settle() {
    const { net, pays } = settle(S), z = idle(S);
    return ['Standings', `<table><tr><th>Player</th><th>Bought</th><th>Has</th><th>Up/down</th></tr>${S.players.map((p, i) => { const n = net[i].n; return `<tr><td>${esc(p.name)}</td><td>${n0(p.buyin)}</td><td>${n0(p.stack)}</td><td class="${n > 0 ? 'up' : n < 0 ? 'down' : ''}">${n > 0 ? '+' : n < 0 ? '-' : ''}${n ? cash(n) : 'Even'}</td></tr>`; }).join('')}</table><h2>Who pays who</h2>${!z ? '<p class="dim">Finish the hand first. There are chips in the pot.</p>' : pays.length ? `<ul class="list">${pays.map((p) => `<li>${nameOf(p.from)} pays ${nameOf(p.to)} <b>${cash(p.n)}</b></li>`).join('')}</ul>` : '<p class="dim">Everyone is even.</p>'}`];
  },
  bank() {
    const h = me === S.hostId, z = idle(S);
    return ['Bank', `${h ? `<h2>Buy or return chips</h2><form data-f="buyin"><label>Player<select name="p">${opts()}</select></label>${field('Chips', 'n', S.stack, NUM)}<div class="two"><button class="gold" value="1">Add chips</button><button value="-1">Return chips</button></div></form>` : '<p class="dim">The host adds rebuys.</p>'}<h2>Give chips to someone</h2>${z ? `<form data-f="give">${h ? `<label>From<select name="p">${opts()}</select></label>` : `<input type="hidden" name="p" value="${me}">`}<label>To<select name="to">${opts((p) => h || p.id !== me)}</select></label>${field('Chips', 'n', '', NUM)}<button>Give chips</button></form>` : '<p class="dim">You can do this between hands.</p>'}`];
  },
  seats() {
    const z = idle(S);
    return ['Players and seats', `<p class="dim">Match the order to the real table, going clockwise.${z ? '' : ' You can reorder between hands.'}</p><ul class="list">${S.players.map((p) => `<li><b>${esc(p.name)}</b>${p.pin === null ? ' <span class="dim">no phone</span>' : ''}<div class="row" style="flex-wrap:wrap;margin-top:6px"><button data-a="move" data-p="${p.id}" data-v="-1" ${z ? '' : 'disabled'} aria-label="Move ${esc(p.name)} up">Up</button><button data-a="move" data-p="${p.id}" data-v="1" ${z ? '' : 'disabled'} aria-label="Move ${esc(p.name)} down">Down</button><button data-a="out" data-p="${p.id}" data-v="${p.out ? '' : 1}">${p.out ? 'Bring back' : 'Sit out'}</button>${!S.hand ? `<button data-a="button" data-p="${p.id}">Button</button>` : ''}${p.id !== S.hostId ? `<button class="danger" data-a="remove" data-p="${p.id}" ${z ? '' : 'disabled'}>Remove</button>` : ''}</div></li>`).join('')}</ul><h2>Add someone without a phone</h2><form data-f="add">${field('Name', 'name', '', 'maxlength="16" required')}<button>Add player</button></form><p class="dim">You act for them. If they join later with the same name, the seat becomes theirs.</p>`];
  },
  blinds() { return ['Blinds and buy-in', idle(S) ? `<form data-f="blinds"><div class="two">${field('Small blind', 'sb', S.sb, NUM)}${field('Big blind', 'bb', S.bb, NUM)}${field('Ante', 'ante', S.ante, NUM)}${field('Chips per buy-in', 'stack', S.stack, NUM)}</div>${field('Buy-in in $', 'value', S.value, 'type="number" inputmode="decimal" min="0" step="0.01" required')}<button class="gold">Save</button></form><p class="dim">The buy-in and its dollar price set what each chip is worth at settle-up.</p>` : '<p class="dim">You can change these between hands.</p>']; },
  log() { return ['Hand history', `<ul class="list">${[...S.log].reverse().map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`]; },
  ranks() { return ['Hand rankings', `<table>${[['Straight flush', '5 in a row, same suit'], ['Four of a kind', '9 9 9 9'], ['Full house', 'K K K 4 4'], ['Flush', '5 of one suit'], ['Straight', '5 in a row'], ['Three of a kind', '7 7 7'], ['Two pair', 'J J 3 3'], ['Pair', '10 10'], ['High card', 'A high']].map(([a, b]) => `<tr><td>${a}</td><td class="dim">${b}</td></tr>`).join('')}</table>`]; },
};
function show(k, keep) { const [t, b] = D[k](), y = dlg.scrollTop; dlg.dataset.k = k; dlg.innerHTML = `<div><div class="dh"><h2>${t}</h2><button data-a="close">Close</button></div>${b}</div>`; if (!dlg.open) dlg.showModal(); dlg.scrollTop = keep ? y : 0; }

// ---------- input
const turnAct = (t, extra) => run({ t, p: S.turn, hand: S.hand, street: S.street, cur: S.cur, ...extra });
const A = {
  tab: (d) => { tab = d.v; render(); }, open: (d) => start(d.v), leave, watch() { watching = true; render(); }, unwatch() { watching = false; render(); },
  menu: () => show('menu'), invite: () => show('invite'), dlg: (d) => show(d.v), close: () => dlg.close(),
  async share() { try { if (navigator.share) await navigator.share({ title: S.name, url: link() }); else { await navigator.clipboard.writeText(link()); toast('Link copied'); } } catch (e) { if (e.name !== 'AbortError') toast(link()); } },
  deal: () => run({ t: 'deal', hand: S.hand }), in: () => run({ t: 'out', p: me, v: false }),
  out: (d) => run({ t: 'out', p: d.p || me, v: !!d.v }), undo: async () => { if (await run({ t: 'undo', v0: row.v })) dlg.close(); },
  host: () => confirm('Take over as host? The host runs the bank and can act for others.') && run({ t: 'takehost' }),
  move: (d) => run({ t: 'move', p: d.p, d: +d.v }), button: (d) => run({ t: 'button', p: d.p }).then((ok) => ok && toast('Button moved')), remove: (d) => confirm(`Remove ${get(S, d.p).name}?`) && run({ t: 'remove', p: d.p }),
  actfor() { view = 'actfor'; render(); }, fold: () => turnAct('fold'), call: () => turnAct('call'),
  openraise() { raising = true; amount = options(S, S.turn).min; render(); }, noraise() { raising = false; render(); },
  chip: (d) => { const o = options(S, S.turn); amount = Math.min(o.max, (amount || 0) + +d.v); render(); }, amt: (d) => { amount = +d.v; render(); },
  raise: () => turnAct('raise', { to: amount }),
  pick(d) { const a = picks[d.i] ||= []; const i = a.indexOf(d.v); i < 0 ? a.push(d.v) : a.splice(i, 1); render(); },
  award: () => run({ t: 'award', hand: S.hand, winners: S.pots.map((_, i) => picks[i] || []) }),
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { if (app.contains(document.activeElement)) document.activeElement.blur(); A[b.dataset.a](b.dataset); } else if (e.target === dlg) dlg.close(); });
document.addEventListener('input', (e) => { if (e.target.id === 'amt') { amount = Math.floor(+e.target.value) || 0; $('#go').textContent = raiseText(options(S, S.turn)); } });
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)), num = (k) => Number(d[k]);
  document.activeElement?.blur();
  const nums = () => ({ sb: num('sb'), bb: num('bb'), ante: num('ante'), stack: num('stack'), value: num('value') });
  try {
    switch (f.dataset.f) {
      case 'find': return start(d.code);
      case 'create': {
        if (busy) return; busy = true;
        try {
          code = newCode(); const id = crypto.randomUUID();
          const s = newTable({ code, name: d.table, ...nums(), host: { id, name: d.name, pin: await pinHash(code, d.name, d.pin) } });
          await write(1, s); sit(id, d.name);
        } catch (x) { code = ''; throw x; } finally { busy = false; }
        await start(code); return;
      }
      case 'join': {
        const id = crypto.randomUUID(), pin = await pinHash(code, d.name, d.pin);
        const joined = await run({ t: 'join', by: id, id, name: d.name, pin });
        if (joined) { const p = joined.players.find((q) => q.name.toLowerCase() === d.name.trim().toLowerCase()); sit(p.id, p.name); if (!get(S, p.id)) S = joined; render(); }
        return;
      }
      case 'buyin': if (await run({ t: 'buyin', p: d.p, n: num('n') * +(e.submitter?.value || 1) })) toast('Done'); return;
      case 'give': if (await run({ t: 'give', p: d.p, to: d.to, n: num('n') })) toast('Done'); return;
      case 'add': await run({ t: 'add', id: crypto.randomUUID(), name: d.name }); return;
      case 'blinds': if (await run({ t: 'settings', ...nums() })) dlg.close(); return;
    }
  } catch (x) { say(x); }
});
function start(c) { openedAt = Date.now(); setTimeout(() => code && !row && render(), 4200); return open(c); }

db.subscribeConnectionStatus((s) => { const was = online; online = s === 'authenticated'; everOnline ||= online; if (was !== online && code && S) render(); });
let lock; const wake = async () => { if (document.visibilityState === 'visible' && (!lock || lock.released)) try { lock = await navigator.wakeLock?.request('screen'); } catch {} };
document.addEventListener('visibilitychange', wake); document.addEventListener('click', wake);
addEventListener('hashchange', () => { const c = location.hash.slice(1); if (c && c.toUpperCase() !== code) start(c); });
if (location.hash.length > 1) start(location.hash.slice(1)); else render();
