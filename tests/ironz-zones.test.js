// IronZ zones reach every screen: settings, saved zones, the shared zone module and the HR calculator.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
function load(store) {
  const w = { console, Math, JSON, Date, localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, DB: { synced: [], syncKey(k) { this.synced.push(k); } } };
  w.window = w; vm.createContext(w);
  for (const f of ['js/triathlon-rules.js', 'js/triathlon-engine.js', 'js/ironz-zones.js', 'js/training-zones.js', 'js/zone-calculator.js']) vm.runInContext(src(f), w, { filename: f });
  return w;
}
const R = require('../sources-of-truth/triathlon/triathlon-rules.json');

// Old saved zones are rewritten once from their test numbers; everything else in the entry stays.
{ const store = { trainingZones: JSON.stringify({
    running: { referenceDist: '5K', referenceTime: '20:00', vdot: 49.8, zones: { z2: { paceRange: '8:40–9:35 /mi' } } },
    biking: { ftp: 250, zones: { z2: { wattRange: '138–188 W' } } },
    swimming: { tPaceSec: 107, tPaceStr: '1:47', referenceDist: '400m', zones: { z2: { paceRange: 'old' } } },
    strength: { bench: { weight: 225, type: '1rm' } } }) };
  const w = load(store), Z = w.IronZones;
  assert.strictEqual(Z.refreshStored(), true); assert.deepStrictEqual(w.DB.synced, ['trainingZones']);
  const all = JSON.parse(store.trainingZones);
  assert.deepStrictEqual(Object.keys(all.running.zones), ['z1', 'z2', 'z3', 'z4', 'z5', 'z6']);
  assert.strictEqual(all.biking.zones.z2.wattRange, '139-188 W'); assert.strictEqual(all.biking.zones.z6.wattRange, 'over 300 W');
  assert.strictEqual(all.running.zones.z2.paceRange, '7:47-8:48/mi'); assert.strictEqual(all.running.zones.z1.paceRange, 'slower than 8:48/mi');
  assert.strictEqual(all.swimming.zones.z4.paceRange, '1:45-1:50/100m'); assert.strictEqual(all.running.zones.z3.name, 'Steady');
  assert.strictEqual(all.running.vdot, 49.8); assert.deepStrictEqual(all.strength, { bench: { weight: 225, type: '1rm' } });
  assert.strictEqual(Z.refreshStored(), false, 'runs once'); assert.strictEqual(w.DB.synced.length, 1);
  // Threshold pace alone works too, and entries without numbers are left alone.
  const s2 = { trainingZones: JSON.stringify({ running: { thresholdPace: '7:00' }, biking: { note: 'no ftp' } }) }, w2 = load(s2);
  w2.IronZones.refreshStored(); const a2 = JSON.parse(s2.trainingZones);
  assert.strictEqual(a2.running.zones.z4.paceRange, '6:56-7:25/mi'); assert.deepStrictEqual(a2.biking, { note: 'no ftp' }); }

// Same numbers as triathlon plans, same names everywhere.
{ const w = load({}), T = w.TrainingZones.computeAllZones({ running_5k: '20:00', cycling_ftp: 250, swim_css: '1:47' }), E = require('../js/triathlon-engine.js');
  const plan = E.zones({ run5kSec: 1200, ftp: 250, cssSecPer100: 107 }, R);
  for (const [k, s] of [['run', 'run'], ['bike', 'bike'], ['swim', 'swim']]) for (let i = 0; i < 6; i++) {
    assert.strictEqual(T[k]['z' + (i + 1)].name, R.zones.names[i]); assert.strictEqual(T[k]['z' + (i + 1)].lo, plan[s][i].lo); }
  assert.strictEqual(w.TrainingZones.resolveZone(T, 'bike', 'Z2'), '139-188 W'); assert(/max/.test(T.rpe.z6));
  const b = w.calculateBikeZonesFromFTP(250); assert.deepStrictEqual([b.zones.z2.name, b.zones.z6.high], ['Easy', null]);
  const hr = w.calculateHRZones({ age: 35, lthr: 170, restingHR: 50 }); assert.strictEqual(hr.tier, 3);
  assert.deepStrictEqual([hr.zones.z2.name, hr.zones.z2.low, hr.zones.z2.high, hr.zones.z5.low], ['Easy', 145, 153, 170]); }

// Settings screen and calendar labels use IronZ names; no old names left in zone pickers.
{ const app = src('js/app.js'), cal = src('js/calendar.js'), cp = src('js/custom-plan.js');
  assert(/const ZONE_CONFIG = window\.IronZones\.rows\(\)/.test(app));
  for (const s of [cal, cp]) { assert(!/Z2 Aerobic|Z3 Tempo|Z5 VO2 Max|Z6 Sprint/.test(s)); assert(/>Z6 Max</.test(s)); }
  const h = src('index.html'); assert(h.indexOf('js/ironz-zones.js') > h.indexOf('js/triathlon-engine.js') && h.indexOf('js/ironz-zones.js') < h.indexOf('js/app.js')); }
console.log('IronZ zones are used everywhere.');
