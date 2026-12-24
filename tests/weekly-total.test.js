// The weekly total shows lifting apart from everything else, and the two still add up.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js/calendar.js'), 'utf8');
const fn = name => { const i = src.indexOf(`function ${name}(`); return src.slice(i, src.indexOf('\n}\n', i) + 2); };
let day;
const w = { SESSION_DESCRIPTIONS: {}, getDataForDate: () => day, _getCompletionDuration: id => (day.done || {})[id], _parseDurMin: v => parseFloat(v) || 0, getEffectiveLoad: l => l, getRestrictedDuration: d => d,
  scaleSessionDuration: s => s, _strengthDisplayDurationMin: () => null, _readWorkoutDurationMin: x => x.duration || 0, _estimateStrengthSessionMin: () => 40 };
vm.createContext(w); vm.runInContext(['getDayTotals', '_librarySessionSteps', '_intervalMin', '_stepsTotalMin', '_baseWorkout', '_ownMinutes', '_calV2IsRestEntry', '_calV2IsSessionDisciplineRestricted'].map(fn).join('\n'), w);
const totals = d => { day = { scheduledWorkouts: [], loggedWorkouts: [], ...d }; const t = w.getDayTotals('2026-12-22'); return [t.totalMin, t.strengthMin]; };
const ride = { id: 1, type: 'cycling', discipline: 'bike', duration: 60 }, lift = { id: 2, type: 'weightlifting', discipline: 'strength', duration: 45 };
assert.deepStrictEqual(totals({ scheduledWorkouts: [ride, lift] }), [105, 45]);
assert.deepStrictEqual(totals({ scheduledWorkouts: [ride, lift], done: { 'session-sw-2': '30' } }), [90, 30], 'the time it really took');
assert.deepStrictEqual(totals({ loggedWorkouts: [{ id: 3, type: 'weightlifting', exercises: [{}] }, { id: 4, type: 'running', duration: 20 }] }), [60, 40]);
assert.deepStrictEqual(totals({ planEntry: { raceId: 'r', discipline: 'strength', load: 'moderate', duration: 50 } }), [50, 50]);
assert.deepStrictEqual(totals({ scheduledWorkouts: [ride, lift], restriction: { action: 'remove' } }), [0, 0]);
// Each session is listed with its own minutes, and plannedOnly ignores how long it really took.
{ const d = { scheduledWorkouts: [ride, lift], loggedWorkouts: [], done: { 'session-sw-1': '75' } }; day = d;
  const mins = p => w.getDayTotals('2026-12-22', p).items.map(i => [i.id, i.min]).join(' ');
  assert.strictEqual(mins(false), 'session-sw-1,75 session-sw-2,45'); assert.strictEqual(mins(true), 'session-sw-1,60 session-sw-2,45'); }
// A workout counts for its own length, never a standard one's. This is a 35-minute brick whose standard version is 60.
{ const brick = { raceId: 'r', discipline: 'brick', load: 'easy', duration: 35, libraryWorkout: { main_set: { type: 'mixed', blocks: [{ zone: 'Z2', duration_min: 25 }, { zone: 'Z2', duration_min: 10 }] } } };
  w.getSessionTemplate = () => ({ duration: 60, steps: [{ duration: 60, zone: 2 }] });
  assert.deepStrictEqual(totals({ planEntry: brick }), [35, 0]);
  assert.deepStrictEqual(totals({ planEntry: { ...brick, libraryWorkout: null } }), [35, 0], 'the saved time, even with no steps attached');
  // Edits move the total by exactly what changed. A distance has no time, so it changes nothing.
  const own = { id: 9, discipline: 'run', load: 'easy', duration: 40, templateWorkout: { duration: 40, steps: [{ duration: 10, zone: 1 }, { reps: 3, duration: 8, rest: 2, zone: 4 }] } };
  const edit = intervals => totals({ scheduledWorkouts: [{ ...own, aiSession: { intervals } }] })[0];
  assert.strictEqual(edit([{ duration: '10 min' }, { reps: 3, duration: '8 min', restDuration: '2 min' }]), 40, 'opening the editor changes nothing');
  assert.strictEqual(edit([{ duration: '10 min' }, { reps: 4, duration: '8 min', restDuration: '2 min' }]), 50, 'one more rep and its rest');
  assert.strictEqual(edit([{ duration: '10 min' }, { reps: 4, duration: '400 m' }]), 40);
  // Taking one sport off a day leaves the others.
  assert.deepStrictEqual(totals({ scheduledWorkouts: [own, lift], restriction: { action: 'remove', disciplines: ['run'] } }), [45, 45]); }
console.log('Weekly total splits out strength.');
