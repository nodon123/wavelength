// Grouping tests for lib.js (reshuffle randomness and zero-repeats mode).   Run:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { assignGroups, noRepeatGroups, pairKey } from '../lib.js';

const students = (n) => Array.from({ length: n }, (_, i) => ({ id: 's' + String(i).padStart(3, '0') }));
const byGroup = (map) => { const by = {}; for (const id in map) (by[map[id]] = by[map[id]] || []).push(id); return Object.values(by); };
const pairsOf = (map) => byGroup(map).flatMap(ms => ms.flatMap((a, i) => ms.slice(i + 1).map(b => pairKey(a, b))));

// Simulate a class: apply each round's groups to the history like the server does.
function runRounds(n, rounds, { pairsMode, count }) {
  const list = students(n);
  let history = {}, rr = null, groups = {}, repeats = 0, worst = 0;
  for (let r = 0; r < rounds; r++) {
    const res = noRepeatGroups({ list, count, locked: [], groups, history, rr, pairsMode, seed: r + 1 });
    byGroup(groups).forEach(ms => ms.forEach((a, i) => ms.slice(i + 1).forEach(b => { const k = pairKey(a, b); history[k] = history[k] || 1; })));
    for (const k of pairsOf(res.map)) { if (history[k]) { repeats++; } history[k] = (history[k] || 0) + 1; worst = Math.max(worst, history[k]); }
    // everyone is placed, group sizes are balanced
    assert.equal(Object.keys(res.map).length, n);
    const sizes = byGroup(res.map).map(g => g.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, 'sizes ' + sizes);
    groups = res.map; rr = res.rr;
  }
  return { repeats, worst };
}

test('zero repeats, pairs: 30 students get a new partner for all 29 rounds', () => {
  const { repeats } = runRounds(30, 29, { pairsMode: true, count: 15 });
  assert.equal(repeats, 0);
});

test('zero repeats, pairs, odd class: 31 students, no repeated pair (the trio may repeat) for 15 rounds', () => {
  const list = students(31);
  let history = {}, rr = null, groups = {};
  for (let r = 0; r < 15; r++) {
    const res = noRepeatGroups({ list, count: 15, locked: [], groups, history, rr, pairsMode: true, seed: r + 7 });
    const gs = byGroup(res.map);
    assert.equal(gs.length, 15); assert.equal(gs.filter(g => g.length === 3).length, 1);
    gs.filter(g => g.length === 2).forEach(([a, b]) => assert.ok(!history[pairKey(a, b)], 'repeat pair in round ' + (r + 1)));
    pairsOf(res.map).forEach(k => { history[k] = (history[k] || 0) + 1; });
    groups = res.map; rr = res.rr;
  }
});

test('zero repeats, groups of 3: 30 students, no repeats for 5 rounds', () => {
  const { repeats } = runRounds(30, 5, { pairsMode: false, count: 10 });
  assert.equal(repeats, 0);
});

test('reshuffle is random: a lone student does not always land in the first group', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(assignGroups(students(1), 6, [], null, null, i)['s000']);
  assert.ok(seen.size >= 4, 'only groups ' + [...seen]);
});

test('reshuffle is random: two reshuffles in a row differ', () => {
  const a = assignGroups(students(30), 6, [], null, null, 1), b = assignGroups(students(30), 6, [], null, null, 1);
  assert.notDeepEqual(a, b);
});

test('locked groups stay put in both modes', () => {
  const list = students(12); const prev = {}; list.forEach((s, i) => { prev[s.id] = i % 4; });
  const locked = [true, false, false, false];
  const plain = assignGroups(list, 4, locked, prev, null, 3);
  const zr = noRepeatGroups({ list, count: 4, locked, groups: prev, history: {}, rr: null, pairsMode: false, seed: 3 }).map;
  for (const m of [plain, zr]) list.forEach(s => { if (prev[s.id] === 0) assert.equal(m[s.id], 0); else assert.notEqual(m[s.id], 0); });
});
