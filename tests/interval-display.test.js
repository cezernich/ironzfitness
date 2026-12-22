// Custom and generated workouts draw their intervals without errors. Runs the real calendar function.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const cal = fs.readFileSync(path.join(__dirname, '..', 'js/calendar.js'), 'utf8');
const from = cal.indexOf('function buildAiIntervalsList('), to = cal.indexOf('\n}\n', from) + 3;
assert(from > 0 && to > from);
const zones = { running: { zones: { z1: { paceRange: 'slower than 8:48/mi' }, z3: { paceRange: '7:14-7:47/mi' } } }, biking: { zones: { z3: { wattRange: '189-225 W' } } } };
const w = { localStorage: { getItem: k => k === 'trainingZones' ? JSON.stringify(zones) : null, setItem() {} }, escHtml: s => String(s), console };
w.window = w; vm.createContext(w); vm.runInContext(cal.slice(from, to), w);
const draw = (intervals, type) => w.buildAiIntervalsList({ intervals }, type);
const run = draw([{ name: 'Warmup', duration: '10 min', effort: 'Z1' }, { name: 'Tempo', reps: 3, duration: '8 min', restDuration: '2 min', effort: 'Z3' }, { name: 'Walk', duration: '2 min', effort: 'RW' }], 'running');
assert(run.includes('7:14-7:47/mi') && run.includes('slower than 8:48/mi') && run.includes('3 × 8 min'));
assert(draw([{ name: 'Steady', duration: '20 min', effort: 'Z3' }], 'cycling').includes('189-225 W'));
assert(draw([{ name: 'Steady', duration: '20 min', effort: 'Z3', target: '200 W' }], 'cycling').includes('200 W'), 'an interval can carry its own target');
const yoga = draw([{ name: 'Pigeon Pose', duration: '2 min', details: 'Left side' }], 'yoga'); assert(yoga.includes('Left side') && yoga.includes('2 min') && !/Z[1-6]/.test(yoga), 'poses have no zone: ' + yoga);
console.log('Interval lists draw.');
