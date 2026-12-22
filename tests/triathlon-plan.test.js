// Checks the layer that connects the triathlon engine to the app: rollout gate, workouts, calendar sessions, replacement.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), src = f => fs.readFileSync(path.join(root, f), 'utf8');
assert.strictEqual(src('js/triathlon-rules.js'), require('../scripts/build-triathlon-rules.js').render(), 'js/triathlon-rules.js is out of date. Run: node scripts/build-triathlon-rules.js');
const html = src('index.html'), order = ['js/triathlon-rules.js', 'js/triathlon-engine.js', 'js/triathlon-workouts.js', 'js/triathlon-plan.js', 'js/planner.js'].map(f => html.indexOf(`src="${f}"`));
assert(order.every((p, i) => p > 0 && (!i || p > order[i - 1])), 'scripts load in order before planner.js');

const store = {}, w = { localStorage: { getItem: k => k in store ? store[k] : null }, console,
  _buildStrengthForPlan: () => ({ name: 'Full Body', duration: 45, exercises: [{ name: 'Back Squat', sets: 3, reps: '8' }] }) };
w.window = w; vm.createContext(w);
const planner = src('js/planner.js'); // use the app's real test workouts
const from = planner.indexOf('const SESSION_DESCRIPTIONS = {'), to = planner.indexOf('\n};', from) + 3;
vm.runInContext(planner.slice(from, to) + '\nwindow.getSessionTemplate = (d, l) => (SESSION_DESCRIPTIONS[d] || {})[l] || null;', w);
for (const f of ['js/triathlon-rules.js', 'js/triathlon-engine.js', 'js/triathlon-workouts.js', 'js/triathlon-plan.js']) vm.runInContext(src(f), w);
const T = w.TriathlonPlan, plain = v => JSON.parse(JSON.stringify(v));

// Rollout: admin accounts only, and only stamped races.
assert.strictEqual(T.enabled(), false); w._userRole = 'user'; assert.strictEqual(T.enabled(), false); w._userRole = 'admin'; assert.strictEqual(T.enabled(), true);
assert.strictEqual(T.handles({ type: 'ironman' }), false); assert.strictEqual(T.handles({ planEngine: 'steady' }), true);

// Athlete: units, age and race-time conversion.
store.profile = JSON.stringify({ birthday: '1990-01-01', gender: 'female', weight: '150' });
store.trainingZones = JSON.stringify({ biking: { ftp: 200 }, swimming: { css: 110 }, running: { referenceDist: '10K', referenceTime: '50:00' } });
let a = plain(T.readAthlete()); assert(Math.abs(a.weightKg - 68.04) < 0.1 && a.sex === 'female' && a.age >= 35 && a.ftp === 200 && a.cssSecPer100 === 110);
assert(a.run5kSec > 1420 && a.run5kSec < 1450, '10K 50:00 is about a 24:00 5K');
store.trainingZones = JSON.stringify({ biking: null, swimming: null, running: null }); a = plain(T.readAthlete()); assert(!a.ftp && !a.cssSecPer100 && !a.run5kSec);

// Test dates: the saved one, or a newer logged test for that sport.
store.profile = JSON.stringify({ last_test: { sport: 'bike', recorded_at: '2026-12-10T09:00:00Z' } });
store.trainingZones = JSON.stringify({ biking: { ftp: 200, testedAt: '2026-08-01T00:00:00Z' }, running: { referenceDist: '5K', referenceTime: '22:00', calculatedAt: '2026-09-02T00:00:00Z' }, swimming: { css: 110 } });
assert.deepStrictEqual(plain(T.readAthlete()).testedOn, { bike: '2026-12-10', run: '2026-09-02' });
store.profile = JSON.stringify({ birthday: '1990-01-01', gender: 'female', weight: '150' }); store.trainingZones = '{}';

// Workouts always add up to the planned time and hard minutes.
let n = 0;
const steps = (wk, share, label) => wk.sessions.filter(s => s.type !== 'race' && s.type !== 'test').forEach(s => {
  const x = T.workout(s, share), total = x.steps.reduce((t, q) => t + T.stepMin(q), 0), hard = x.steps.filter(q => q.zone >= 3 && q.zone < 6).reduce((t, q) => t + q.duration * (q.reps || 1), 0); n++;
  assert(Math.abs(total - s.min) <= 3, `${label} ${s.sport} ${s.type}: steps ${total}, planned ${s.min}`);
  assert(x.steps.every(q => q.duration > 0), `${label} positive steps`);
  if (s.hard >= 5 && !['openers', 'shakeout'].includes(s.type)) assert(Math.abs(hard - s.hard) <= Math.max(4, s.hard * 0.12), `${label} ${s.sport} ${s.type}: hard ${hard}, planned ${s.hard}`);
});
const day = n => T.today() && new Date(Date.parse(T.today() + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const base = { id: 'race-1', name: 'Test Race', planEngine: 'steady', goal: 'get_faster', date: day(7 * 26) };
for (const type of ['sprint', 'olympic', 'halfIronman', 'ironman']) for (const goal of ['finish', 'pr']) for (const h of [undefined, 4, 12]) {
  const race = { ...base, type, goal, triInputs: { weeklyHours: h, strengthPerWeek: 2 } }, P = T.plan(race);
  P.weeks.forEach(k => steps(k, k.moderateShare, `${type} ${goal} wk${k.week}`));
  const E = plain(T.entriesFor(race, P));
  assert.strictEqual(new Set(E.map(e => e.id)).size, E.length, 'every session has its own id, including two on one day');
  assert(E.every(e => e.date >= T.today() && e.date < race.date && e.duration > 0 && e.raceId === 'race-1' && e.rulesVersion));
  assert(E.filter(e => e.discipline === 'strength').every(e => E.some(o => o.date === e.date && o.discipline === 'bike' || o.discipline === 'run')), 'strength sits on a training day');
  assert(E.some(e => e.isThresholdTest && e.thresholdTestType === 'BIKE_FTP_20'), 'bike test scheduled');
}

// Goal and test numbers reach the plan (the old path dropped both).
const peak = r => T.plan({ ...base, type: 'ironman', ...r }).targetPeakHours;
assert(peak({ goal: 'pr' }) > peak({ goal: 'finish' }));

// Start date and secondary races.
let race = { ...base, type: 'ironman', triInputs: { startDate: day(3), weeklyHours: 9 } };
assert(plain(T.entriesFor(race, T.plan(race))).every(e => e.date >= day(3)));
store.events = JSON.stringify([{ id: 'b', date: day(30), priority: 'B' }, { id: 'race-1', date: race.date, priority: 'A' }]);
const E = plain(T.entriesFor(race, T.plan(race))), close = E.filter(e => Math.abs(Date.parse(e.date) - Date.parse(day(30))) <= 3 * 864e5);
assert(close.every(e => e.date !== day(30) && e.load === 'easy' && e.discipline !== 'strength'), 'easy around a B race, nothing on the day');
delete store.events;

// Suggested days a week follow level and goal.
{ const fit = { age: 36, sex: 'female', weightKg: 60, ftp: 260, cssSecPer100: 85, run5kSec: 1080 }, slow = { ...fit, ftp: 80, cssSecPer100: 190, run5kSec: 2600 };
  const d = (athlete, goal) => T.defaultDays({ ...race, goal, triInputs: { athlete } });
  assert.deepStrictEqual([d(fit, 'finish'), d(fit, 'pr'), d({ age: 36 }, 'finish'), d({ age: 36 }, 'get_faster'), d({ age: 36 }, 'pr'), d(slow, 'pr')], [7, 7, 6, 7, 7, 6]); }

// Each step shows its target in the athlete's own numbers, and race-day targets are in the preview.
{ const fit = { ftp: 250, cssSecPer100: 107, run5kSec: 1200 }, r = { ...race, triInputs: { athlete: fit, strengthPerWeek: 0 } }, Z = T.zonesFor(r);
  assert.deepStrictEqual([T.targetText(Z, 'bike', 2), T.targetText(Z, 'run', 1), T.targetText(Z, 'run', 4), T.targetText(Z, 'swim', 6)], ['139-188 W', 'slower than 8:48/mi', '6:45-7:14/mi', 'faster than 1:41/100m']);
  const steps = plain(T.entriesFor(r, T.plan(r))).flatMap(e => e.templateWorkout ? e.templateWorkout.steps : []);
  assert(steps.length && steps.filter(q => q.zone && !q.byFeel).every(q => q.target), 'every zoned step has a target');
  assert(T.previewHtml(r).includes('Race-day targets'));
  const none = { ...race, triInputs: { athlete: {}, strengthPerWeek: 0 } };
  assert(plain(T.entriesFor(none, T.plan(none))).flatMap(e => e.templateWorkout ? e.templateWorkout.steps : []).every(q => !q.target || q.byFeel), 'untested athletes get zones by feel only');
  const hill = steps.find(q => q.byFeel); assert(hill && hill.target === 'by feel', 'hills never show a flat-ground pace'); }

// Trips reach the calendar, and the preview says what the plan works around.
for (const level of ['lighter', 'rest', 'off']) {
  const r = { ...race, triInputs: { bySport: { swim: 0.5, bike: 2, run: 2.5 }, strengthPerWeek: 2, timeOff: [{ name: 'Ski <trip>', start: day(14), end: day(20), level, sports: level === 'off' ? undefined : ['run', 'swim'] }] } };
  const x = plain(T.entriesFor(r, T.plan(r))).filter(e => e.date >= day(14) && e.date <= day(20)), pv = T.previewHtml(r);
  if (level === 'off') assert.strictEqual(x.length, 0); else assert(x.every(e => e.discipline !== 'bike') && x.some(e => e.trip));
  if (level === 'rest') assert(x.every(e => e.load === 'easy' && e.discipline !== 'strength'));
  assert(pv.includes('Ski &lt;trip&gt;') && pv.includes(T.LEVEL[level][0]) && !pv.includes('Ski <trip>'));
}

// Replacement keeps history and unrelated sessions, and clears only what this plan takes over.
const old = [{ id: 1, date: day(-3), raceId: 'old-a' }, { id: 2, date: day(5), raceId: 'old-a' }, { id: 3, date: day(5), raceId: 'other' }, { id: 4, date: day(6) }];
race = { ...race, supersedes: ['old-a'] };
const next = plain(T.replacement(race, { schedule: old, trainingPlan: old })), ids = next.workoutSchedule.filter(e => !e.planEngine).map(e => e.id);
assert.deepStrictEqual(ids, [1, 3, 4]); assert.deepStrictEqual(next.trainingPlan.map(e => e.id || e.discipline), [1, 3, 4, 'race']);
const again = plain(T.replacement(race, { schedule: next.workoutSchedule, trainingPlan: next.trainingPlan }));
assert.strictEqual(again.workoutSchedule.length, next.workoutSchedule.length, 'rebuilding does not duplicate sessions'); assert.strictEqual(again.trainingPlan.length, next.trainingPlan.length);

assert.throws(() => T.plan({ ...base, type: 'ironman', date: day(20) }), /too close/);
const pv = T.previewHtml({ ...race, name: '<b>x</b>' }); assert(pv.includes('Biggest week') && !pv.includes('undefined') && !pv.includes('NaN'));
// A plan starting midweek doesn't preview days that are already over.
{ const mon = d => { const t = new Date(d + 'T00:00:00Z'); return new Date(t - ((t.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); };
  const wed = new Date(Date.parse(mon(day(14)) + 'T00:00:00Z') + 2 * 864e5).toISOString().slice(0, 10), first = o => { const h = T.previewHtml({ ...base, type: 'ironman', triInputs: { weeklyHours: 9, startDate: o } }), i = h.indexOf('Week 1'); return h.slice(i, h.indexOf('Biggest week ·', i)); };
  assert(/>Mon</.test(first(mon(wed))) && first(mon(wed)).startsWith('Week 1 ·')); assert(!/>(Mon|Tue)</.test(first(wed)) && />Wed</.test(first(wed)) && first(wed).startsWith('Week 1, starting')); }
console.log(n + ' workouts add up. All connection checks hold.');
