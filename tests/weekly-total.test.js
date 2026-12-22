// The weekly total shows lifting apart from everything else, and the two still add up.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js/calendar.js'), 'utf8');
const fn = name => { const i = src.indexOf(`function ${name}(`); return src.slice(i, src.indexOf('\n}\n', i) + 2); };
let day;
const w = { SESSION_DESCRIPTIONS: {}, getDataForDate: () => day, _getCompletionDuration: id => (day.done || {})[id], _parseDurMin: v => parseFloat(v) || 0, getEffectiveLoad: l => l, getRestrictedDuration: d => d,
  scaleSessionDuration: s => s, _strengthDisplayDurationMin: () => null, _readWorkoutDurationMin: x => x.duration || 0, _estimateStrengthSessionMin: () => 40 };
vm.createContext(w); vm.runInContext(fn('getDayTotals') + fn('_weekTimeText'), w);
const totals = d => { day = { scheduledWorkouts: [], loggedWorkouts: [], ...d }; const t = w.getDayTotals('2026-12-22'); return [t.totalMin, t.strengthMin]; };
const ride = { id: 1, type: 'cycling', discipline: 'bike', duration: 60 }, lift = { id: 2, type: 'weightlifting', discipline: 'strength', duration: 45 };
assert.deepStrictEqual(totals({ scheduledWorkouts: [ride, lift] }), [105, 45]);
assert.deepStrictEqual(totals({ scheduledWorkouts: [ride, lift], done: { 'session-sw-2': '30' } }), [90, 30], 'the time it really took');
assert.deepStrictEqual(totals({ loggedWorkouts: [{ id: 3, type: 'weightlifting', exercises: [{}] }, { id: 4, type: 'running', duration: 20 }] }), [60, 40]);
assert.deepStrictEqual(totals({ planEntry: { raceId: 'r', discipline: 'strength', load: 'moderate', duration: 50 } }), [50, 50]);
assert.deepStrictEqual(totals({ scheduledWorkouts: [ride, lift], restriction: { action: 'remove' } }), [0, 0]);
assert.deepStrictEqual([[480, 90], [300, 0], [45, 45], [0, 0], [119.6, 59.6]].map(a => w._weekTimeText(...a)), ['6h 30m training + 1h 30m strength', '5h est.', '45m strength', '', '1h training + 1h strength']);
console.log('Weekly total splits out strength.');
