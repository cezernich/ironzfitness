// Builds plans for every race x level x goal x background and checks the triathlon method's rules on each week.
// All athletes are synthetic.
const A = require('assert'), E = require('../js/triathlon-engine.js'), R = require('../sources-of-truth/triathlon/triathlon-rules.json');
const O = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']; let n = 0; const fails = {};
const ck = (ok, rule, ctx) => { if (!ok) (fails[rule] = fails[rule] || []).push(ctx); };
const start = '2027-01-04', D = 86400000;
// A full rest day, unless this athlete trains 7 days: then one day is a single short easy swim or ride.
let sevens = 0;
const restCheck = (k, level, goal, x) => {
  if (O.some(d => !k.sessions.some(s => s.day === d))) return;
  sevens++;
  ck(k.kind === 'load' && !(level === 'beginner' || level === 'intermediate' && goal === 'finish'), 'full rest day kept', x);
  ck(O.some(d => { const a = k.sessions.filter(s => s.day === d); return a.length === 1 && a[0].sport !== 'run' && a[0].type === 'easy' && !a[0].hard && a[0].min <= 60; }), 'seventh day is short and easy', x);
};
for (const raceType of ['sprint','olympic','halfIronman','ironman']) for (const level of ['beginner','intermediate','advanced']) for (const goal of ['finish','get_faster','pr'])
for (const cur of [undefined,3,6,10,15]) for (const who of [null,'swim','bike','run']) for (const w of [8,12,17,24,36]) for (const age of [30,55]) for (const maxWeeklyHours of [undefined, 8, 20]) {
  const raceDate = new Date(Date.parse(start) + ((w - 1) * 7 + 6) * D).toISOString().slice(0,10);
  const inp = { raceType, level, goal, currentWeeklyHours: cur, raceDate, startDate: start, age, maxWeeklyHours };
  if (who) inp.athlete = { age, sex: 'male', weightKg: 75, cssSecPer100: who === 'swim' ? 170 : 95, ftp: who === 'bike' ? 120 : 290, run5kSec: who === 'run' ? 2300 : 1200 };
  const P = E.generate(inp, R), c = JSON.stringify(inp); n++;
  A.deepStrictEqual(P, E.generate(inp, R));
  ck(P.weeks.length === w, 'covers every week', c);
  ck(P.planWeeks <= 24 && (P.planWeeks >= 12 || P.flags.some(f => f.code === 'SHORT_NOTICE')), 'plan 12-24 weeks', c);
  ck(P.peakHours <= Math.max(P.input.currentWeeklyHours, P.weeks.slice(0, P.maintenanceWeeks).reduce((a, k) => Math.max(a, k.hours), 0)) * 2.27 + 0.1, 'peak <= 2.25x current', c);
  let prev = null, run = 0, prevRun = null;
  const bst = { r: P.input.recentLongRun, b: P.input.recentLongRide };
  P.weeks.forEach((k, i) => {
    if (!k.raceWeek) ck(k.counts.bike >= 3, 'at least 3 rides', c + ' wk' + k.week);
    if (k.kind === 'load') {
      ck(k.longRun <= Math.max(bst.r * 1.1, bst.r + 5) + 1 && k.longRide <= Math.max(bst.b * 1.1, bst.b + 10) + 1, 'long sessions grow <=10%', c + ' wk' + k.week);
      if (P.ride) ck(k.longRide <= P.ride.target + 1, 'ride within split target', c + ' wk' + k.week);
      bst.r = Math.max(bst.r, k.longRun); bst.b = Math.max(bst.b, k.longRide);
      for (const sp of ['bike', 'run']) { const L = k.sessions.find(z => z.sport === sp && z.type === 'long').min; ck(k.sessions.every(z => z.sport !== sp || z.min <= L + 1), 'long session is the longest', c + ' wk' + k.week + sp); }
    }
    const x = `${c} wk${k.week}`;
    if (k.kind === 'load') {
      if (prev) ck(k.hours <= prev * 1.10 + 0.16, 'hours up <=10%', x + ` ${prev}->${k.hours}`);
ck(k.longRun <= 181, 'long run never over 3 hours', x);
      prevRun = k.longRun;
      prev = k.hours; run++; ck(run <= 3, 'max 3 load weeks in a row', x);
      ck(k.low.total >= 0.785 && k.low.total <= 0.86, 'total low ~80%', x + ' ' + k.low.total.toFixed(2));
      for (const s of ['swim','bike','run']) ck(k.low[s] >= 0.745 && k.low[s] <= 0.86, 'sport low 75-85%', x + ` ${s} ${k.low[s].toFixed(2)}`);
    } else run = 0;
    if (k.kind === 'recovery' && prev) ck(k.hours <= prev * 0.71 && k.hours >= prev * 0.59, 'recovery -30 to -40%', x + ` ${prev}->${k.hours}`);
    if (!k.raceWeek) {
    const hd = O.map(d => k.sessions.filter(s => s.day === d && s.sport !== 'swim' && s.hard > 0));
    ck(hd.filter(h => h.length).length <= R.intensity.maxHardDays[k.stage], 'hard day cap', x);
    hd.forEach((h, d) => { ck(h.length < 2, 'no hard bike+run same day', x); ck(!(h.length && hd[(d + 1) % 7].length), 'no back-to-back hard days', x); });
    }
    restCheck(k, level, goal, x);
    if (k.raceWeek) { const r = k.sessions.find(s => s.type === 'race'); ck(r && k.sessions.every(s => s.min <= 60), 'race week is short', x); }
    if (k.test) ck((Date.parse(raceDate) - Date.parse(k.start)) / D - 6 > 30, 'no test within 30 days', x);
  });
  const T = P.weeks.slice(-R.taperWeeks[raceType]); T.forEach((k, i) => i && ck(k.hours < T[i-1].hours, 'taper falls weekly', c));
  const top = Math.max(...P.weeks.map(k => k.hours)); if (!P.flags.some(f => f.code === 'SHORT_NOTICE')) ck(P.weeks.filter(k => k.hours >= top * 0.9).length >= 2, 'peak held 2+ weeks', c);
}
// Chosen days: every long-day pair the wizard allows, with 4 to 7 training days.
let dn = 0;
for (const level of ['beginner','intermediate','advanced']) for (const raceType of ['sprint','ironman']) for (const lr of O) for (const lb of O) {
  const gap = Math.min(Math.abs(O.indexOf(lr) - O.indexOf(lb)), 7 - Math.abs(O.indexOf(lr) - O.indexOf(lb))); if (gap < 1) continue;
  for (const off of [[], ['Mon'], ['Fri'], ['Mon','Fri'], ['Tue','Thu'], ['Mon','Wed','Fri']]) {
    const days = O.filter(d => !off.includes(d) || d === lr || d === lb);
    const P = E.generate({ raceType, level, goal: 'pr', raceDate: '2027-06-20', startDate: start, days, longRideDay: lb, longRunDay: lr }, R); dn++;
    P.weeks.forEach(k => { const x = `${level} ${raceType} run ${lr} ride ${lb} off ${off} wk${k.week}`;
      if (k.raceWeek) return;
      ck(k.sessions.every(s => days.includes(s.day)), 'only chosen days', x);
      restCheck(k, level, 'pr', x);
      ck(k.sessions.find(s => s.sport === 'bike' && s.type === 'long').day === lb && k.sessions.find(s => s.sport === 'run' && s.type === 'long').day === lr, 'long days honoured', x);
      const hd = O.map(d => k.sessions.filter(s => s.day === d && s.sport !== 'swim' && s.hard > 0));
      hd.forEach((h, d) => { ck(h.length < 2, 'no hard bike+run same day', x); ck(!(h.length && hd[(d + 1) % 7].length), 'no back-to-back hard days', x); });
      O.forEach(d => { const by = k.sessions.filter(s => s.day === d && s.type !== 'brick').map(s => s.sport); ck(new Set(by).size === by.length, 'one session per sport per day', x); ck(by.length <= 3, 'at most 3 sessions a day', x); });
      if (off.length <= 1) ck(!k.notes.length && k.low.total <= 0.9, 'nothing dropped with 6+ days', x + ' ' + k.notes);
    });
  }
}
console.log(dn + ' day-choice plans');
for (let k = 4; k < 40; k++) for (const cy of [3,4]) A.strictEqual(E.layout(k, cy).length, k);
const P = E.generate({ raceType:'ironman', level:'intermediate', goal:'pr', currentWeeklyHours:10, raceDate:'2027-09-12', startDate:'2027-01-04', age:30 }, R);
const wk = P.weeks.find(k => k.stage === 'peak' && k.kind === 'load');
const m = E.midweek(wk, [{ hard: wk.hardMinutes }], 'Wed'); A(m.sessions.every(s => s.hard === 0));
A.strictEqual(E.midweek(wk, [{ hard: 0 }], 'Mon').changes.length, 0);
A.strictEqual(E.lowCeiling('run', { maxHr: 190 }, R).bpm, 148);
// IronZ zones: six per pace or power sport, five for heart rate, in order, and the easy line is the top of Z2.
{ const a = { ftp: 250, cssSecPer100: 107, run5kSec: 1200, lthr: { run: 170, bike: 165 } }, z = E.zones(a, R);
  A.deepStrictEqual(Object.keys(z).sort(), ['bike', 'bikeHr', 'run', 'runHr', 'swim']);
  A.deepStrictEqual(z.bike.map(b => [b.lo, b.hi]), [[null, 138], [139, 188], [189, 225], [226, 263], [264, 300], [301, null]]);
  for (const s of ['run', 'swim']) { A.strictEqual(z[s].length, 6); z[s].slice(1, 5).forEach(b => A(b.lo > b.hi, s + ' pace gets faster through the zones')); }
  A.strictEqual(z.runHr.length, 5); A.strictEqual(z.runHr[4].hi, null);
  A.strictEqual(E.lowCeiling('bike', a, R).watts, z.bike[1].hi); A.strictEqual(E.lowCeiling('run', a, R).secPerMile, z.run[1].hi); A.strictEqual(E.lowCeiling('swim', a, R).secPer100, z.swim[1].hi);
  A.strictEqual(E.lowCeiling('run', { lthr: { run: 170 } }, R).bpm, 153);
  A.deepStrictEqual(E.zones({}, R), {}, 'no tests, no zones');
  // Race targets: shorter races and stronger athletes ride harder, and age-group Ironman pacing stays in Z2.
  const L = ['beginner', 'intermediate', 'advanced'], T = ['ironman', 'halfIronman', 'olympic', 'sprint'];
  for (const t of T) for (const l of L) { const x = E.raceTargets(t, l, a, R); A(x.bike.pctFtp[0] < x.bike.pctFtp[1] && x.bike.watts[0] < x.bike.watts[1]); A(x.run.range[0] < x.run.range[1]); }
  for (let i = 1; i < T.length; i++) A(E.raceTargets(T[i], 'intermediate', a, R).bike.pctFtp[0] > E.raceTargets(T[i - 1], 'intermediate', a, R).bike.pctFtp[0]);
  for (let i = 1; i < L.length; i++) A(E.raceTargets('ironman', L[i], a, R).bike.pctFtp[0] > E.raceTargets('ironman', L[i - 1], a, R).bike.pctFtp[0]);
  A(E.raceTargets('ironman', 'intermediate', a, R).bike.pctFtp[1] <= R.zones.bikePctFtp[1], 'Ironman bike target stays in Z2 below advanced');
  A.strictEqual(E.raceTargets('ironman', 'beginner', {}, R).bike.watts, null); A.strictEqual(E.raceTargets('fiveK', 'beginner', a, R), null); } A.strictEqual(E.lowCeiling('bike', { maxHr: 190, ftp: 250 }, R).metric, 'power');
const sc = (o) => E.scoreAthlete(Object.assign({ age: 30, sex: 'male' }, o), R);
A.strictEqual(sc({ swim400Sec: 420, swim200Sec: 200 }).scores.swim, sc({ cssSecPer100: 110 }).scores.swim);
A.strictEqual(sc({ ftp: 263, weightKg: 75.14 }).scores.bike, 67); A.strictEqual(sc({ run5kSec: 1920 }).scores.run, 33);
A(sc({ run5kSec: 1500, age: 60 }).scores.run > sc({ run5kSec: 1500 }).scores.run); A(sc({ ftp: 250, weightKg: 65 }).scores.bike > sc({ ftp: 250, weightKg: 90 }).scores.bike);
A.deepStrictEqual([E.weakSport({ swim: 10, bike: 99, run: 60 }, R).sport, E.weakSport({ swim: 10, bike: 99, run: 60 }, R).steps], ['swim', 2]);
A.strictEqual(E.weakSport({ swim: 50, bike: 60, run: 55 }, R), null);
const rt = (ftp, o) => E.rideTarget(Object.assign({ raceType: 'ironman', level: 'intermediate', goal: 'get_faster', athlete: ftp && { ftp, weightKg: 75, age: 30, sex: 'male' } }, o), R);
A(rt(200).split > rt(300).split); A(rt(300, { goal: 'pr' }).target > rt(300, { goal: 'finish' }).target);
A.deepStrictEqual(rt(260, { goalBikeMin: 200, goalFinishMin: 500 }), rt(260)); // self-reported times are ignored
A.strictEqual(rt(260, { athlete: { ftp: 260, weightKg: 75, age: 62, sex: 'female' } }).split, rt(260).split); // same power, same speed
A.strictEqual(rt(null, { level: 'beginner' }).basis, 'level, until the bike test'); A.strictEqual(rt(260, { raceType: 'sprint' }), null);
for (const race of Object.keys(R.taperWeeks)) for (const g of ['finish', 'get_faster', 'pr']) { const h = R.peakHours[race]; A(h.beginner[g] < h.intermediate[g] && h.intermediate[g] < h.advanced[g]); }
// Trips, time off, B races and hours by sport.
let bn = 0; const add = (iso, d) => new Date(Date.parse(iso) + d * D).toISOString().slice(0, 10), rise = {};
for (const level of ['beginner','intermediate','advanced']) for (const raceType of ['olympic','ironman']) for (const at of [0, 7, 40, 75, 120]) for (const len of [2, 6, 7, 10, 16]) for (const lv of ['lighter','rest','off']) for (const sports of [undefined, ['run','swim']])
for (const by of [undefined, { swim: 0.4, bike: 1.7, run: 2.5 }]) {
  const b = { name: 'Trip', start: add(start, at), end: add(start, at + len - 1), level: lv, sports };
  const inp = { raceType, level, goal: 'get_faster', raceDate: '2027-09-12', startDate: start, currentWeeklyHours: 6, recentLongRide: 100, recentLongRun: 70, currentBySport: by, breaks: [b] };
  const P = E.generate(inp, R), base = E.generate({ ...inp, breaks: [] }, R); bn++;
  let run = 0, prev = 0;
  P.weeks.forEach((k, i) => { const x = `${level} ${raceType} ${lv} day ${at} for ${len} ${sports || ''} ${by ? 'by sport' : ''} wk${k.week}`;
    k.sessions.forEach(s => { const date = add(k.start, O.indexOf(s.day)); if (date < b.start || date > b.end || s.sport === 'race') return;
      ck(lv !== 'off', 'nothing planned when completely off', x); if (sports) ck(sports.includes(s.sport), 'only sports available on the trip', x);
      if (lv === 'rest') ck(!s.hard && s.min <= 60, 'rest week is short and easy', x); ck(!s.test, 'no tests on a trip', x); });
    if (k.kind === 'load') { run++; ck(run <= 3, 'max 3 load weeks around trips', x); if (prev) ck(k.builtMin <= prev * 1.1 + 10, 'no catching up after a trip', x + ` ${prev}->${k.builtMin}`); prev = k.builtMin; } else run = 0;
    ck(k.sessions.every(s => s.sport === 'race' || s.min > 0 && s.hard >= 0 && s.hard <= s.min), 'sane sessions', x);
    if (k.tripDays >= 4) ck(k.hours <= base.weeks[i].hours + 0.1 || base.weeks[i].kind === 'recovery', 'a trip never adds training', x);
  });
  if (by && at === 7 && len === 2 && lv === 'lighter' && !sports) { const w1 = P.weeks[0], m = sp => w1.sessions.filter(s => s.sport === sp).reduce((a, s) => a + s.min, 0) / 60;
    ck(m('run') >= 2 && m('bike') <= 2.2, 'week 1 stays near current sport hours', `${level} ${raceType} run ${m('run')} bike ${m('bike')}`);
    ck(w1.sessions.filter(s => s.sport === 'swim').every(s => s.min >= 18), 'swims worth doing', `${level}`); }
}
{ // A tune-up 70.3: easy week, nothing on race day, easy after.
  const P = E.generate({ raceType: 'ironman', level: 'advanced', goal: 'pr', raceDate: '2027-09-12', startDate: start, currentWeeklyHours: 10, bRaces: [{ date: '2027-07-10', type: 'halfIronman' }] }, R), all = P.weeks.flatMap(k => k.sessions.map(s => ({ ...s, date: add(k.start, O.indexOf(s.day)) })));
  A(!all.some(s => s.date === '2027-07-10')); A(all.filter(s => s.date >= '2027-07-06' && s.date <= '2027-07-16').every(s => !s.hard)); A.strictEqual(P.weeks.find(k => k.start === '2027-07-05').kind, 'recovery');
}
A(E.generate({ raceType: 'ironman', level: 'intermediate', goal: 'pr', raceDate: '2027-09-12', startDate: start, breaks: [{ name: 'X', start: '2027-08-09', end: '2027-08-15', level: 'off' }] }, R).flags.some(f => f.code === 'BREAK_IN_PEAK'));
for (const [end, f] of [['2027-02-07', 0.85], ['2027-02-11', 0.75], ['2027-02-14', 0.75], ['2027-02-21', 0.6]]) { // full weeks and part weeks off both come back gently
  const P = E.generate({ raceType: 'ironman', level: 'intermediate', goal: 'pr', raceDate: '2027-09-12', startDate: start, currentWeeklyHours: 8, breaks: [{ name: 'X', start: '2027-02-01', end, level: 'off' }] }, R);
  const before = P.weeks.filter(k => k.kind === 'load' && k.start < '2027-02-01').pop(), after = P.weeks.find(k => k.kind === 'load' && k.start > end);
  A(after.builtMin <= before.builtMin * f * 1.1 + 10, `comeback after ${end}: ${before.builtMin} -> ${after.builtMin}`);
}
A(sevens > 1000, 'seven-day weeks are actually built');
console.log(bn + ' plans with trips, ' + sevens + ' seven-day weeks');
// Tests: when they start, how far apart they are, and which sports.
{ const A0 = { age: 30, sex: 'female', weightKg: 60, ftp: 200, cssSecPer100: 110, run5kSec: 1400 }, D0 = 864e5, idx = d => O.indexOf(d);
  const tests = (athlete, o = {}) => E.generate({ raceType: 'ironman', goal: 'pr', raceDate: '2027-09-12', startDate: '2026-12-22', athlete, ...o }, R).weeks.map(k => ({ ...k, t: k.sessions.filter(s => s.test) }));
  const first = (W, s) => W.find(k => k.t.some(x => x.sport === s)), rec = W => W.find(k => k.kind === 'recovery');
  let W = tests(A0); for (const s of ['bike', 'run']) A.strictEqual(first(W, s).week, rec(W).week, 'recent or undated number: first recovery week');
  W = tests({ ...A0, testedOn: { bike: '2026-09-01', run: '2026-12-01', swim: '2026-12-01' } }); A.strictEqual(first(W, 'bike').week, 2, 'old number: week 2'); A.strictEqual(first(W, 'run').week, rec(W).week); A.strictEqual(W[1].t.length, 1, 'only the old one');
  W = tests({ age: 30, sex: 'female', weightKg: 60 }); A.strictEqual(first(W, 'bike').week, 2, 'no number: week 2');
  for (const level of ['beginner', 'intermediate', 'advanced']) for (const raceType of ['sprint', 'olympic', 'halfIronman', 'ironman']) for (const age of [30, 55]) for (const lr of O) for (const lb of O) for (const a of [A0, { ...A0, ftp: undefined }, {}]) for (const n of [5, 6, 7]) {
    if (lr === lb) continue; const days = O.filter(d => d === lr || d === lb || O.indexOf(d) >= 7 - n);
    const W2 = tests({ ...a, age }, { level, raceType, longRunDay: lr, longRideDay: lb, days, raceDate: '2027-07-11' }), at = {}, all = [];
    ck(!W2[0].t.length, 'no test in week 1', `${level} ${raceType} ${lr}/${lb}`);
    W2.forEach(k => k.t.forEach(s => { const x = `${level} ${raceType} ${lr}/${lb} n${n} wk${k.week}`;
      ck(at[s.sport] == null || k.week - at[s.sport] >= R.testing.minWeeksBetween, 'same test too soon', x); ck(at[s.sport] == null || k.kind === 'recovery', 'repeat tests sit in recovery weeks', x); at[s.sport] = k.week;
      if (s.sport === 'swim') ck(s.day !== lr && s.day !== lb, 'swim test off the long days', x); all.push((k.week * 7 + idx(s.day))); }));
    all.sort((p, q) => p - q).forEach((d, i) => i && ck(d - all[i - 1] >= 2, 'a day between tests', `${level} ${raceType} ${lr}/${lb} n${n}`));
    ck(at.bike && at.run && at.swim, 'every sport gets tested', `${level} ${raceType} ${lr}/${lb} n${n}`); }
}
console.log(n + ' plans'); for (const [r, v] of Object.entries(fails)) console.log('FAIL', r, v.length, v[0], '|', v[v.length-1]);
if (Object.keys(fails).length) process.exit(1);
console.log('all rules hold');

