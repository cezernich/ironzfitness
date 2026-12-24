// Training overview: phases, past weeks and the no-plan view all come from the athlete's own calendar.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const add = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const NOW = '2027-03-11', MON = '2027-03-08'; // a Thursday, and its Monday

function setup(store) {
  let reads = 0;
  const cal = src('js/calendar.js'), fn = n => { const i = cal.indexOf(`function ${n}(`); return cal.slice(i, cal.indexOf('\n}\n', i) + 2); };
  const w = { console, getTodayString: () => NOW, document: {}, SESSION_DESCRIPTIONS: {}, localStorage: { getItem: k => { reads++; return k in store ? JSON.stringify(store[k]) : null; } }, getEffectiveLoad: l => l, getRestrictedDuration: d => d, scaleSessionDuration: s => s,
    _strengthDisplayDurationMin: () => null, _readWorkoutDurationMin: x => x.duration || 0, _estimateStrengthSessionMin: () => 40, _expandRepeatGroups: x => x };
  w.window = w; vm.createContext(w);
  vm.runInContext('const ICONS = { bike: "<svg data-bike>" }; let _calBatch = null;' + ['withCalendarBatch', '_calRead', 'getDataForDate', 'loadCompletionMeta', 'isSessionComplete', '_getCompletionDuration', '_parseDurMin', 'getDayTotals', '_isAbandonedSession', '_librarySessionSteps', '_intervalMin', '_stepsTotalMin', '_baseWorkout', '_ownMinutes', '_calV2IsRestEntry', '_calV2IsSessionDisciplineRestricted'].map(fn).join('\n') + src('js/training-overview.js'), w);
  return { T: w.TrainingOverview, reads: () => reads };
}
let id = 0;
function setupToday() { const d = new Date(), t = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return setup({ events: [{ id: 'R', name: 'Lake', date: add(t, 70), priority: 'A' }], workoutSchedule: [{ id: 'a', date: t, discipline: 'run', duration: 30, phase: 'Build', raceId: 'R' }] }).T; }
const s = (date, discipline, duration, more) => ({ id: 's' + (++id), date, discipline, type: discipline, duration, source: 'onboarding_v2', ...more });
const at = (week, day, ...a) => s(add(MON, week * 7 + day), ...a);

// A race plan: 2 past weeks, this one, and 5 to go.
{
  const race = { id: 'R', name: '<b>Lake</b>', type: 'ironman', date: add(MON, 5 * 7 + 6), priority: 'A' };
  const phase = ['Maintenance', 'Maintenance', 'Build', 'Build', 'Peak', 'Peak', 'Taper', 'Race Week'], mins = [300, 330, 360, 220, 400, 420, 250, 90];
  const schedule = phase.flatMap((p, i) => [at(i - 2, 1, 'bike', mins[i] - 60, { phase: p, raceId: 'R', templateWorkout: { duration: mins[i] - 60, steps: [{ duration: 60, zone: 2 }, { duration: 10, reps: 2, rest: 0, zone: 4 }] } }), at(i - 2, 2, 'strength', 60, { phase: p, raceId: 'R' })]);
  const done = schedule[0], store = { events: [race], workoutSchedule: schedule, trainingPlan: [{ date: race.date, raceId: 'R', phase: 'Race', discipline: 'race', load: 'race' }],
    completedSessions: { ['session-sw-' + done.id]: { workoutId: 'w1' }, ['session-sw-' + schedule[4].id]: {} }, workouts: [{ id: 'w1', date: done.date, isCompletion: true, completedSessionId: 'session-sw-' + done.id, duration: 200 }] };
  const { T, reads } = setup(store), S = T.season(NOW);
  assert.strictEqual(S.weeks.length, 8); assert.strictEqual(S.current, 2);
  assert.deepStrictEqual([...S.phases.map(p => `${p.name} ${p.from} ${p.count}`)], ['Maintenance 0 2', 'Build 2 2', 'Peak 4 2', 'Taper 6 2'], 'race week is part of the taper');
  assert.strictEqual(T.phaseText(S, 3), 'Build, week 2 of 2');
  assert.deepStrictEqual([S.weeks[0].planned, S.weeks[0].done], [300, 200], 'past weeks keep the plan and what was really done');
  assert.deepStrictEqual([S.weeks[1].planned, S.weeks[1].done], [330, 0]); assert.strictEqual(S.weeks[2].done, 300);
  assert.deepStrictEqual([...S.weeks.map(w => w.light)], [false, false, false, true, false, false, true, true]);
  assert.strictEqual(S.weeks[7].races.length, 1); assert.strictEqual(S.weeks[7].planned, 90, 'the race itself is not training time');
  assert(reads() < 15, 'saved lists are parsed once, not once a day: ' + reads());
  assert(T.weekHtml(S).includes('data-bike'), 'icons come from the global const');
  assert(/Training overview<\/b> <small>(Maintenance|Build|Peak|Taper)</.test(setupToday().buttonHtml()), 'the button names the current phase');
  const week = T.weekHtml(S), season = T.seasonHtml(S, { tab: 'season', sel: 0, zoom: -1 });
  assert(week.includes('5h training + 1h strength'), 'lifting stays apart from training hours');
  assert(week.includes('Easy 75%') && week.includes('Moderate and hard 25%')); assert(!week.includes('Training for something?'));
  assert(season.includes('&lt;b&gt;Lake') && !season.includes('<b>Lake'), 'race names are typed by people');
  for (const p of S.phases) assert(season.includes(`to-phase-name">${p.name}<`)); assert.strictEqual(season.split('to-phase--line').length - 1, 3, 'a line at every phase change');
  assert(season.includes('3h 20m <small>done of 5h')); assert(season.includes('Maintenance runs Feb 22 to Mar 7.'));
  const zoomed = T.seasonHtml(S, { tab: 'season', sel: 4, zoom: 2 }); assert.strictEqual(zoomed.split('data-to="week"').length - 1, 2); assert(zoomed.includes('data-i="4" aria-pressed="true"'));
}
// A race that was removed: its unfinished past workouts vanish on their own. Completed ones and workouts with no race stay.
{
  const old = at(0, 0, 'brick', 35, { raceId: 'GONE' }), kept = at(0, 1, 'run', 40, { raceId: 'GONE' }), own = at(0, 2, 'swim', 30);
  const store = { events: [], workoutSchedule: [old, kept, own], completedSessions: { ['session-sw-' + kept.id]: {} }, trainingPlan: [{ date: MON, raceId: 'GONE', discipline: 'swim', load: 'easy', duration: 45 }] };
  const now = () => setup(store).T.season(NOW).weeks[0]; let k = now();
  assert.deepStrictEqual([k.planned, k.done, !!k.sports.brick], [70, 40, false]);
  store.events = [{ id: 'GONE', name: 'Back', date: add(MON, 90) }]; assert.strictEqual(now().sports.brick.planned, 35, 'worked out fresh each time');
  delete store.events; assert(now().sports.brick, 'races not loaded yet is not the same as removed');
}
// No plan: everything they added or logged shows, with no invented phases, and a way to build a plan.
{
  const mine = [at(0, 0, 'run', 30, { source: undefined }), at(3, 0, 'yoga', 20, { source: undefined })], logged = [{ id: 'x', date: add(MON, -13), type: 'running', duration: 45, source: 'strava' }, { id: 'old', date: add(MON, -90), type: 'running', duration: 45, source: 'strava' }];
  const { T } = setup({ workoutSchedule: mine, workouts: logged }), S = T.season(NOW);
  assert.strictEqual(S.race, null); assert.strictEqual(S.phases.length, 0); assert.strictEqual(S.weeks.length, 6, 'from the first week in the last month to the last thing scheduled');
  assert.deepStrictEqual([S.weeks[0].planned, S.weeks[0].done], [0, 45], 'an unplanned workout counts as done, not planned');
  assert(!S.weeks.some(w => w.light)); const html = T.seasonHtml(S, { tab: 'season', sel: S.current, zoom: -1 });
  assert(html.includes('Everything on your calendar') && html.includes('Build my plan') && !html.includes('to-phase-name'));
}
// Nothing at all: one empty week, no errors.
{ const { T } = setup({}), S = T.season(NOW); assert.strictEqual(S.weeks.length, 1); assert(T.weekHtml(S).includes('Nothing on your calendar this week')); assert(!/NaN|undefined/.test(T.weekHtml(S) + T.seasonHtml(S, { sel: 0, zoom: -1 }))); }
// A race with no built workouts is not a plan.
{ const { T } = setup({ events: [{ id: 'Z', name: 'Z', date: add(MON, 60), priority: 'A' }], workoutSchedule: [at(0, 0, 'run', 30)] }); assert.strictEqual(T.season(NOW).race, null); }
// Loaded after the calendar it reads from.
{ const h = src('index.html'); assert(h.indexOf('js/calendar.js"') < h.indexOf('js/training-overview.js"')); }
console.log('Training overview matches the calendar.');
