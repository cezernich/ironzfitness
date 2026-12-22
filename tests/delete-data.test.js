// Deleting data removes the account's copy too. Otherwise the next load brings it back.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function load(store, online = true) {
  const calls = [], timers = [];
  const from = table => { const q = { table, op: null, filters: {} }, chain = {
    upsert(v) { q.op = 'upsert'; q.value = v; calls.push(q); return chain; }, delete() { q.op = 'delete'; calls.push(q); return chain; }, select() { q.op = q.op || 'select'; return chain; },
    eq(k, v) { q.filters[k] = v; return chain; }, in(k, v) { q.filters[k] = [...v]; return chain; }, then(ok, no) { return (online ? Promise.resolve({ data: [], error: null }) : Promise.reject(new Error('offline'))).then(ok, no); } }; return chain; };
  const user = { id: 'user-1' }, w = { console: { log() {}, warn() {}, error() {} }, navigator: { onLine: online }, document: { addEventListener() {}, dispatchEvent() {} }, addEventListener() {}, CustomEvent: function () {},
    setTimeout: fn => timers.push(fn), clearTimeout: n => { if (n) timers[n - 1] = null; },
    localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }, key: i => Object.keys(store)[i], get length() { return Object.keys(store).length; } },
    supabaseClient: { from, auth: { getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: { user } } }) } } };
  w.window = w; vm.createContext(w); vm.runInContext(src('js/db.js') + '\n;window.DB = DB;', w);
  return { DB: w.DB, calls, flush: async () => { for (let i = 0; i < timers.length; i++) if (timers[i]) await timers[i](); } };
}

(async () => {
  let store = { events: '[{"id":"r1"}]', workoutSchedule: '[{"id":"s1"}]', trainingPlan: '[{}]', theme: '"dark"', hydrationLog: '{}' };
  let t = load(store);
  assert.strictEqual(await t.DB.deleteData(['events', 'workoutSchedule', 'trainingPlan'], ['theme', 'hydrationLog']), true);
  assert.deepStrictEqual([store.events, store.workoutSchedule, store.trainingPlan, store.theme], ['[]', '[]', '[]', undefined]);
  await t.flush();
  const saved = k => t.calls.find(c => c.table === 'user_data' && c.op === 'upsert' && c.value.data_key === k);
  for (const k of ['events', 'workoutSchedule', 'trainingPlan']) { assert(saved(k), k + ' reaches the account'); assert.strictEqual(saved(k).value.data_value.length, 0); }
  for (const table of ['race_events', 'training_sessions']) assert(t.calls.some(c => c.table === table && c.op === 'delete' && c.filters.user_id === 'user-1'), table + ' is emptied for this user only');
  const gone = t.calls.find(c => c.table === 'user_data' && c.op === 'delete');
  assert.deepStrictEqual(gone.filters, { user_id: 'user-1', data_key: ['theme', 'hydrationLog'] });
  assert(t.calls.filter(c => c.op === 'delete').every(c => c.filters.user_id === 'user-1'), 'never deletes without a user filter');
  // Offline: gone here, and the caller is told the account still has it.
  store = { theme: '"dark"' }; t = load(store, false); assert.strictEqual(await t.DB.deleteData([], ['theme']), false); assert.strictEqual(store.theme, undefined);

  // The Data Management buttons use it. None of them only clears this device.
  for (const [file, fn] of [['js/app.js', 'clearRacesAndPlan'], ['js/app.js', 'clearAllData'], ['js/workouts.js', 'clearWorkouts'], ['js/nutrition.js', 'clearNutrition']]) {
    const s = src(file), i = s.indexOf(`function ${fn}(`), body = s.slice(i, s.indexOf('\n}\n', i));
    assert(i > 0 && body.includes('DB.deleteData(') && !body.includes('localStorage.removeItem'), fn);
  }
  console.log('Deleted data stays deleted.');
})().catch(e => { console.error(e); process.exit(1); });
