import { html, useState, useEffect, useRef } from './vendor/preact-htm.js';
import { G, info } from './content.js';

export const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  del(k) { try { localStorage.removeItem(k); } catch (_) {} },
};
export const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const first = (n) => String(n || '').trim().split(/\s+/)[0];
export const short = (n) => { const [f, l] = String(n || '').trim().split(/\s+/); return l ? f + ' ' + l[0] + '.' : (f || ''); };
export const fmt = (sec) => { const a = Math.abs(Math.round(sec)); return (sec < 0 ? '+' : '') + Math.floor(a / 60) + ':' + String(a % 60).padStart(2, '0'); };
// The public address students should use. The server supplies the production domain, so the
// QR code stays public even when the facilitator opened a private Vercel deployment link.
const baseOf = (base) => (base || location.origin).replace(/\/$/, '');
export const joinUrl = (code, base) => baseOf(base) + '/' + code;
export const prettyLink = (code, base) => baseOf(base).replace(/^https?:\/\//, '') + '/' + code;

export async function post(body) {
  const r = await fetch('/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch (_) {}
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong (' + r.status + ')'), { status: r.status, code: j.code });
  return j;
}

// Polls the class state. Cheap when nothing changed (server answers "same").
export function usePoll({ code, role, sid, pin, skey, interval = 2500, enabled = true }) {
  const [state, setState] = useState({ data: null, error: null, offline: false, offset: 0 });
  const ref = useRef({ v: null, data: null, fails: 0, n: 0, kick: null });
  const iv = useRef(interval); iv.current = interval;   // the interval can change (e.g. slower after class) without restarting polling
  useEffect(() => {
    if (!enabled || !code) return;
    let stop = false, timer = null;
    ref.current = { v: null, data: null, fails: 0, n: 0, kick: null };
    const tick = async () => {
      const r0 = ref.current;
      const q = new URLSearchParams({ code, role });
      if (sid) q.set('sid', sid);
      if (r0.v != null && r0.data && role !== 'teacher') q.set('v', r0.v);
      if (role === 'student' && sid && r0.n % 5 === 0) q.set('seen', '1');
      r0.n++;
      try {
        const t0 = Date.now();
        const headers = {}; if (pin) headers['x-wl-pin'] = pin; if (skey) headers['x-wl-key'] = skey;
        const r = await fetch('/api/rpc?' + q, { headers, cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw Object.assign(new Error(j.error || 'Error ' + r.status), { status: r.status, code: j.code });
        const offset = j.now - Math.round((t0 + Date.now()) / 2);
        r0.fails = 0;
        if (!j.same) { r0.v = j.v; r0.data = j; }
        if (!stop) setState({ data: r0.data, error: null, offline: false, offset });
      } catch (e) {
        r0.fails++;
        if (!stop) setState(s => ({ ...s, error: e.status ? e.message : s.error, status: e.status, errCode: e.code, offline: !e.status && r0.fails >= 2 }));
      }
      const every = iv.current;
      if (!stop) timer = setTimeout(tick, document.hidden ? Math.max(every, 8000) : r0.fails ? Math.min(10000, every * (1 + r0.fails)) : every);
    };
    ref.current.kick = () => { clearTimeout(timer); tick(); };
    const onVis = () => { if (!document.hidden) ref.current.kick && ref.current.kick(); };
    document.addEventListener('visibilitychange', onVis);
    tick();
    return () => { stop = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [code, role, sid, pin, skey, enabled]);
  return { ...state, refresh: () => ref.current.kick && ref.current.kick() };
}

export function useTick(ms = 1000) { const [, set] = useState(0); useEffect(() => { const i = setInterval(() => set(x => x + 1), ms); return () => clearInterval(i); }, [ms]); }

// Timer math shared by every screen, using the server clock.
export function timing(meta, offset) {
  const now = Date.now() + (offset || 0);
  const ag = meta.agenda || [];
  const segIdx = Math.min(meta.seg || 0, Math.max(0, ag.length - 1));
  const item = ag[segIdx] || { key: 'welcome', mins: 3 };
  const elapsedMs = (meta.segAccum || 0) + (meta.running && meta.segStartedAt ? now - meta.segStartedAt : 0);
  const planned = item.mins * 60;
  const segElapsed = meta.launched && !meta.ended ? elapsedMs / 1000 : 0;
  const segLeft = planned - segElapsed;
  const classElapsed = ((meta.priorMs || 0) + (meta.ended ? 0 : elapsedMs)) / 1000;
  const planTotal = ag.reduce((a, x) => a + x.mins, 0);
  const remaining = ag.slice(segIdx + 1).reduce((a, x) => a + x.mins, 0) * 60;
  const projected = meta.launched && !meta.ended ? (meta.priorMs || 0) / 1000 + Math.max(segElapsed, planned) + remaining : planTotal * 60;
  return { segIdx, item, seg: info(item.key), next: ag[segIdx + 1] ? info(ag[segIdx + 1].key) : null, planned, segElapsed, segLeft, classElapsed, planTotal, projected, overMin: Math.ceil((projected - (meta.budget || planTotal) * 60) / 60) };
}

// Randomness for reshuffles: a fresh random seed every time (crypto where available), so two reshuffles
// in a row never follow a pattern.
export function makeRng(seed) {
  let a = (seed >>> 0) ^ (globalThis.crypto && globalThis.crypto.getRandomValues ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 4294967296));
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const shuffle = (arr, rnd) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
export const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
// Everyone who has already been grouped together this session: the saved history plus today's current groups.
export function metWith(history, groups) {
  const met = new Map(Object.entries(history || {}).map(([k, v]) => [k, Number(v) || 1]));
  const by = {}; for (const id in (groups || {})) { const g = groups[id]; if (g != null) (by[g] = by[g] || []).push(id); }
  Object.values(by).forEach(ms => { for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) { const k = pairKey(ms[i], ms[j]); if (!met.has(k)) met.set(k, 1); } });
  return met;
}

// Make groups. Students in locked groups stay put; everyone else is shuffled and dealt into the smallest
// open group (ties broken at random, so a lone student isn't always Teal).
// With `met` (a Map of pairKey → times already grouped together), "zero repeats" mode: the groups are
// searched so nobody is placed with someone they've already been grouped with, or as few repeats as possible.
export function assignGroups(list, count, locked, prev, met, seed) {
  const rnd = makeRng(seed || 0);
  const res = {}, members = Array.from({ length: count }, () => []);
  const put = (s, g) => { res[s.id] = g; members[g].push(s); };
  const pool = [];
  list.forEach(s => { const g = prev ? prev[s.id] : null; if (g != null && g < count && locked[g]) put(s, g); else pool.push(s); });
  shuffle(pool, rnd);
  const open = [...Array(count).keys()].filter(g => !locked[g]);
  const targets = open.length ? open : [...Array(count).keys()];
  const w = (a, b) => (met && met.get(pairKey(a.id, b.id))) || 0;
  pool.forEach(s => {
    const min = Math.min(...targets.map(g => members[g].length));
    const tied = shuffle(targets.filter(g => members[g].length === min), rnd);
    let best = tied[0], bc = Infinity;
    if (met) tied.forEach(g => { const c = members[g].reduce((t, m) => t + w(s, m), 0); if (c < bc) { bc = c; best = g; } });
    put(s, best);
  });
  if (met && met.size) improve(res, members, targets, pool, w, rnd);
  return res;
}
// Local search for zero-repeats mode: swap two students between open groups whenever that doesn't add repeats.
// Group sizes never change. Restarts from random swaps until nobody repeats or the time budget runs out.
function improve(res, members, targets, pool, w, rnd) {
  if (pool.length < 2 || targets.length < 2) return;
  const ids = new Set(pool.map(s => s.id));
  const costIn = (s, g, skip) => members[g].reduce((t, m) => t + (m === s || m === skip ? 0 : w(s, m)), 0);
  const total = () => targets.reduce((t, g) => { const ms = members[g]; let c = 0; for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) c += w(ms[i], ms[j]); return t + c; }, 0);
  let cost = total();
  const deadline = Date.now() + 250;
  for (let it = 0; cost > 0 && Date.now() < deadline; it++) {
    const a = pool[Math.floor(rnd() * pool.length)], b = pool[Math.floor(rnd() * pool.length)];
    const ga = res[a.id], gb = res[b.id];
    if (ga === gb || !ids.has(a.id) || !ids.has(b.id)) continue;
    const delta = costIn(a, gb, b) + costIn(b, ga, a) - costIn(a, ga) - costIn(b, gb);
    if (delta < 0 || (delta === 0 && rnd() < 0.5)) {
      members[ga].splice(members[ga].indexOf(a), 1, b); members[gb].splice(members[gb].indexOf(b), 1, a);
      res[a.id] = gb; res[b.id] = ga; cost += delta;
    }
  }
}
// Zero-repeats pairs: round-robin rotation (the "circle method") on a fixed random order. With an even
// number of students, nobody repeats a partner for n−1 rounds (29 rounds for 30 students). With an odd
// number, the one left over joins the pair where they repeat least. Returns null when the order no longer
// matches who is here (someone joined or left), so the caller falls back to the search.
export function roundRobin(order, round, ids) {
  if (!order || order.length !== ids.length || !ids.every(id => order.includes(id))) return null;
  const arr = order.length % 2 ? [...order, null] : [...order];
  const n = arr.length; if (round >= n - 1) return null;
  const rest = arr.slice(1), r = round % (n - 1);
  const rot = [arr[0], ...rest.slice(rest.length - r), ...rest.slice(0, rest.length - r)];
  const pairs = []; let extra = null;
  for (let i = 0; i < n / 2; i++) { const a = rot[i], b = rot[n - 1 - i]; if (a == null || b == null) extra = a == null ? b : a; else pairs.push([a, b]); }
  return { pairs, extra };
}
// Zero-repeats reshuffle. Pairs mode (group size 2, nothing locked) uses the round-robin rotation and picks
// a random unused round in which nobody repeats; anything else, or when no clean round is left, uses the search.
// Returns { map, rr } where rr is the rotation to save for next time (null when the search was used).
export function noRepeatGroups({ list, count, locked, groups, history, rr, pairsMode, seed }) {
  const rnd = makeRng(seed || 0);
  const met = metWith(history, groups);
  const ids = list.map(s => s.id);
  if (pairsMode && ids.length >= 2 && !locked.some(Boolean)) {
    const clean = (o, r) => { const x = roundRobin(o, r, ids); return x && x.pairs.every(([a, b]) => !met.get(pairKey(a, b))) ? x : null; };
    let order = rr && rr.order, used = (rr && rr.used) || [], pick = null, r0 = -1;
    if (roundRobin(order, 0, ids)) {
      const rounds = shuffle([...Array(order.length - (order.length % 2 ? 0 : 1)).keys()].filter(r => !used.includes(r)), rnd);
      for (const r of rounds) { pick = clean(order, r); if (pick) { r0 = r; break; } }
    } else {
      for (let t = 0; t < 60 && !pick; t++) { order = shuffle([...ids], rnd); used = []; pick = clean(order, 0); r0 = 0; }
    }
    if (pick) {
      const nPairs = pick.pairs.length, colors = shuffle([...Array(nPairs).keys()], rnd), map = {};
      pick.pairs.forEach(([a, b], i) => { map[a] = colors[i]; map[b] = colors[i]; });
      if (pick.extra) {   // odd number: the extra student joins the pair they've met least
        let best = 0, bc = Infinity;
        shuffle([...pick.pairs.keys()], rnd).forEach(i => { const c = pick.pairs[i].reduce((t, id) => t + (met.get(pairKey(id, pick.extra)) || 0), 0); if (c < bc) { bc = c; best = i; } });
        map[pick.extra] = colors[best];
      }
      return { map, n: nPairs, rr: { order, used: [...used, r0] } };
    }
  }
  // Pairs with no clean rotation round left: look for a pairing where nobody repeats (exact search).
  if (pairsMode && ids.length >= 2 && !locked.some(Boolean)) {
    const m = matchUnmet(ids, met, rnd);
    if (m) {
      const nPairs = Math.floor(ids.length / 2), colors = shuffle([...Array(nPairs).keys()], rnd), map = {};
      m.pairs.forEach(([a, b], i) => { map[a] = colors[i]; map[b] = colors[i]; });
      if (m.extra) {
        let best = 0, bc = Infinity;
        shuffle([...m.pairs.keys()], rnd).forEach(i => { const c = m.pairs[i].reduce((t, id) => t + (met.get(pairKey(id, m.extra)) || 0), 0); if (c < bc) { bc = c; best = i; } });
        map[m.extra] = colors[best];
      }
      return { map, n: nPairs, rr: rr || null };
    }
  }
  return { map: assignGroups(list, count, locked, groups, met, seed), n: count, rr: rr || null };
}
// Backtracking search for pairs nobody has had before (most-constrained student first). With an odd number,
// each student in turn may be the one left over. Gives up after a short time budget.
function matchUnmet(ids, met, rnd) {
  const deadline = Date.now() + 300;
  const free = (a, b) => !met.get(pairKey(a, b));
  const solve = (rest, pairs) => {
    if (!rest.length) return pairs;
    if (Date.now() > deadline) return null;
    let pick = null, opts = null;
    for (const a of rest) { const o = rest.filter(b => b !== a && free(a, b)); if (!opts || o.length < opts.length) { pick = a; opts = o; if (!o.length) return null; } }
    for (const b of shuffle(opts, rnd)) { const r = solve(rest.filter(x => x !== pick && x !== b), [...pairs, [pick, b]]); if (r) return r; }
    return null;
  };
  if (ids.length % 2 === 0) { const r = solve(shuffle([...ids], rnd), []); return r && { pairs: r, extra: null }; }
  for (const x of shuffle([...ids], rnd)) { const r = solve(ids.filter(i => i !== x), []); if (r) return { pairs: r, extra: x }; if (Date.now() > deadline) break; }
  return null;
}
// Groups: either a fixed number of groups, or a target size (the number follows from who is here).
export const MAX_GROUPS = 36;
export function planCount(n, mode, size, count) {
  if (mode === 'size') return Math.max(1, Math.min(MAX_GROUPS, Math.round(n / Math.max(2, size || 4)) || 1));
  return Math.max(1, Math.min(MAX_GROUPS, count || 1));
}
export function sizeRange(n, c) {
  if (!n || !c) return '';
  const lo = Math.floor(n / c), hi = Math.ceil(n / c);
  return lo === hi ? lo + ' per group' : lo + '\u2013' + hi + ' per group';
}
export function pairStats(map, list, met) {
  const by = {}; list.forEach(s => { const g = map[s.id]; if (g == null) return; (by[g] = by[g] || []).push(s); });
  let fresh = 0, rep = 0;
  Object.values(by).forEach(ms => { for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) ((met && met.get(pairKey(ms[i].id, ms[j].id))) ? rep++ : fresh++); });
  return { fresh, rep };
}

export function QR({ text, size = 200, dark = '#0c0d12', light = '#ffffff' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!window.qrcode || !ref.current) return;
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), cell = size / (n + 8), c = ref.current, ctx = c.getContext('2d');
    const dpr = window.devicePixelRatio || 1; c.width = size * dpr; c.height = size * dpr; ctx.scale(dpr, dpr);
    ctx.fillStyle = light; ctx.fillRect(0, 0, size, size); ctx.fillStyle = dark;
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) ctx.fillRect((k + 4) * cell, (r + 4) * cell, Math.ceil(cell), Math.ceil(cell));
  }, [text, size]);
  return html`<canvas ref=${ref} style=${{ width: size + 'px', height: size + 'px', borderRadius: '12px', display: 'block' }} aria-label=${'QR code for ' + text}></canvas>`;
}

export function Toggle({ on }) {
  return html`<span class="toggle" style=${{ justifyContent: on ? 'flex-end' : 'flex-start', background: on ? '#54d68d' : 'rgba(255,255,255,.22)' }}><span></span></span>`;
}
export function Dots({ size = 14 }) {
  return html`<div class="dots">${['#06b6a4', '#7a4dff', '#ff6b5e', '#2e6bff', '#f5a300'].map(c => html`<span style=${{ background: c, width: size + 'px', height: size + 'px' }}></span>`)}</div>`;
}
export function useToast() {
  const [t, set] = useState(null); const r = useRef(null);
  const show = (m) => { set(m); clearTimeout(r.current); r.current = setTimeout(() => set(null), 3000); };
  return [t ? html`<div class="toast" role="status">${t}</div>` : null, show];
}
// A group's shape, drawn as SVG in the current text colour (or `color`).
export function Shape({ g, size = 18, color, style }) {
  const k = G(g);
  return html`<svg viewBox="0 0 24 24" width=${size} height=${size} aria-hidden="true" style=${{ display: 'inline-block', verticalAlign: '-0.15em', flexShrink: 0, ...(style || {}) }}><path d=${k.d} fill=${color || 'currentColor'} /></svg>`;
}
export function colorVars(g) { const k = G(g); return { '--c': k.base, '--cd': k.deep, '--cs': k.soft }; }

export function GuideSheet({ k, onClose, showSay, say, onProj }) {
  const gd = info(k);
  return html`<div class="sheet-wrap"><button class="scrim" aria-label="Close" onClick=${onClose}></button>
    <div class="sheet">
      <div class="grab"></div>
      <div style="display:flex;align-items:center;gap:12px">
        <span style=${{ width: '30px', height: '30px', borderRadius: '50%', background: gd.color, flexShrink: 0 }}></span>
        <div style="flex:1"><div style="font-size:24px;font-weight:900;line-height:1">${gd.name}</div><div style="font-size:13.5px;color:rgba(255,255,255,.6);margin-top:3px">${gd.tagline}${gd.type ? ' · ' + (gd.type === 'learning' ? 'Learning' : 'Connecting') : ''}</div></div>
        <button onClick=${onClose} aria-label="Close" style="width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.08);font-size:18px">×</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:18px">
        ${[[gd.size, 'Group'], [gd.time, 'Time'], [gd.setting, 'Setting']].map(([v, l]) => html`<div style="flex:1;background:#1f2027;border-radius:12px;padding:11px 8px;text-align:center"><div style="font-size:13px;font-weight:800">${v}</div><div style="font-size:10.5px;color:rgba(255,255,255,.5);text-transform:uppercase;margin-top:2px">${l}</div></div>`)}
      </div>
      ${showSay && gd.tip && html`<div style="background:rgba(245,163,0,.1);border:1px solid rgba(245,163,0,.35);border-radius:16px;padding:14px 16px;margin-top:16px;font-size:14px;line-height:1.45;color:#f5d08a"><b>Setup · </b>${gd.tip}</div>`}
      ${showSay && html`<div style="background:rgba(46,107,255,.14);border:1px solid rgba(111,155,255,.4);border-radius:16px;padding:16px;margin-top:16px">
        <div style="font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#9fb9ff">Say this</div>
        <div style="font-size:16px;line-height:1.5;margin-top:6px">“${say}”</div>
        ${onProj && html`<button class="btn-sm" style="margin-top:12px;background:#2e6bff" onClick=${onProj}>Show instructions on projector</button>`}
      </div>`}
      <div style="background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:16px;margin-top:16px">
        <div class="k">Why this game</div><div style="font-size:15px;line-height:1.5;color:rgba(255,255,255,.88);margin-top:6px">${gd.why}</div>
      </div>
      <div class="k" style="margin:20px 2px 12px">How to play</div>
      <div style="display:flex;flex-direction:column;gap:10px">
        ${gd.steps.map((t, i) => html`<div style="display:flex;gap:13px;align-items:flex-start"><span style=${{ width: '26px', height: '26px', borderRadius: '50%', flexShrink: 0, background: gd.color, fontSize: '13px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>${i + 1}</span><span style="font-size:15px;line-height:1.4;padding-top:2px">${t}</span></div>`)}
      </div>
    </div></div>`;
}
