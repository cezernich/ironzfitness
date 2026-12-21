// Named run workouts: right shape, inside every limit, gradual, and the session always adds up.
'use strict';
const assert = require('assert'), E = require('../js/triathlon-engine.js'), W = require('../js/triathlon-workouts.js'), R = require('../sources-of-truth/triathlon/triathlon-rules.json');
const C = R.runWorkouts, L = C.list, sum = a => a.reduce((x, y) => x + y, 0), mins = q => q.duration * (q.reps || 1) + (q.rest || 0) * ((q.reps || 1) - 1);

// Shapes.
let m = W.mainSet(L.bursts, 6); assert.deepStrictEqual([m.set, m.hard, m.total], ['6 x 3 min', 18, 28]);
m = W.mainSet(L.countdown, 5); assert.strictEqual(m.set, '5-4-3-2-1 min'); assert.deepStrictEqual(m.zones, { 4: 12, 5: 3 });
let hard = m.steps.filter(s => s.zone >= 3); assert(hard.every((s, i) => !i || s.duration < hard[i - 1].duration && s.zone >= hard[i - 1].zone), 'Countdown gets shorter and never slower');
m = W.mainSet(L.gears, 3); assert.deepStrictEqual([m.set, m.zones], ['3 x (6-3-1 min)', { 3: 18, 4: 9, 5: 3 }]); assert.strictEqual(m.steps.filter(s => s.recovery).length, 2);

let runs = 0, seen = new Set();
for (const raceType of ['sprint', 'olympic', 'halfIronman', 'ironman']) for (const level of ['beginner', 'intermediate', 'advanced']) for (const goal of ['finish', 'get_faster', 'pr']) for (const h of [3, 7, 12]) for (const w of [8, 14, 24, 36]) for (const trip of [0, 1]) {
  const start = '2027-01-04', raceDate = new Date(Date.parse(start) + ((w - 1) * 7 + 6) * 864e5).toISOString().slice(0, 10), at = `${raceType} ${level} ${goal} ${h}h ${w}w`;
  const P = E.generate({ raceType, level, goal, raceDate, startDate: start, currentWeeklyHours: h, age: 35, breaks: trip ? [{ name: 'Trip', start: '2027-02-02', end: '2027-02-08', level: 'lighter' }] : [] }, R), before = JSON.stringify(P), Q = W.planRuns(P, R), best = {};
  assert.strictEqual(JSON.stringify(P), before, 'the plan passed in is not changed'); assert.deepStrictEqual(W.planRuns(P, R), Q, 'same input, same workouts');
  Q.weeks.forEach((k, i) => {
    assert.strictEqual(k.hardMinutes, P.weeks[i].hardMinutes - sum(P.weeks[i].sessions.map(s => s.hard)) + sum(k.sessions.map(s => s.hard)), at + ' hard minutes stay true');
    assert(k.sessions.filter(s => s.workout).length <= 1);
    k.sessions.forEach((s, j) => {
      const o = P.weeks[i].sessions[j]; assert(s.hard <= o.hard && s.min === o.min, at + ' never harder or longer than planned');
      if (s.strides) assert(s.type === 'easy' && s.hard === 0 && k.kind === 'load');
      if (!s.workout) return;
      const x = s.workout, d = L[x.id], z = {}; runs++; seen.add(x.id);
      assert(x.count >= d.count[0] && x.count <= d.count[1], at + ' count in range');
      assert(x.steps.every(q => q.duration > 0) && Math.abs(sum(x.steps.map(mins)) - s.min) <= 1, `${at} wk${k.week} ${x.name} adds up`);
      x.steps.filter(q => q.zone >= 3 && q.zone < 6).forEach(q => { z[q.zone] = (z[q.zone] || 0) + q.duration * (q.reps || 1); });
      assert.strictEqual(sum(Object.values(z)), s.hard); for (const q in z) assert(z[q] <= C.maxZoneMinutes[level][q], `${at} ${x.name}: ${z[q]} min in Z${q}`);
      const warm = sum(x.steps.filter(q => q.type === 'warmup').map(mins)), cool = x.steps[x.steps.length - 1];
      assert(warm >= (x.id === 'fastFinish' ? 5 : C.shortSession.warmup - 1) && cool.type === 'cooldown' && cool.duration >= 5, at + ' warm-up and cool-down are never squeezed');
      if (x.id !== C.fallback) {
        if (best[x.id] && k.kind === 'load') assert(x.count <= best[x.id] + 1, `${at} ${x.name}: at most one more than before`);
        if (best[x.id] && k.kind !== 'load') assert(x.count < best[x.id], at + ' taper drops the count');
        if (k.kind === 'load' && !s.trip) best[x.id] = Math.max(best[x.id] || 0, x.count);
      }
      if (k.kind === 'recovery') assert.strictEqual(x.id, 'pickups');
    });
    if (k.kind === 'load') assert(k.low.total >= 0.785 && k.low.total <= 0.89, `${at} wk${k.week} easy share ${k.low.total}`);
  });
}
assert.strictEqual(seen.size, Object.keys(L).length, 'every workout gets used: ' + [...seen]);

// Easy runs: warm-up and cool-down, strides on top, and no warm-up off the bike.
for (const s of [{ type: 'easy', min: 40, strides: 8 }, { type: 'long', min: 100 }, { type: 'brick', min: 25 }, { type: 'brick', min: 10 }, { type: 'easy', min: 18 }]) {
  const x = W.easyRun(s, R); assert(Math.abs(sum(x.map(mins)) - s.min) <= 1); assert.strictEqual(x.some(q => q.type === 'warmup'), s.type !== 'brick' && s.min >= 20); }
console.log(runs + ' named run workouts hold.');
