// Your Plan: change, switch and delete races without losing completed work or half-saving.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const s = (id, raceId, n) => ({ id, raceId, planId: 'steady-' + raceId, date: day(n), discipline: 'run' });

function setup({ events, fail = false, raceEvents = [] } = {}) {
  const store = {}, said = [], built = [], synced = [];
  const w = { console, alert: m => said.push(m), confirm: () => w.yes, yes: true, document: { getElementById: () => null, body: {} },
    localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    DB: { syncEvents: () => synced.push('events'), syncSchedule: () => synced.push('workoutSchedule'), syncTrainingPlan: () => synced.push('trainingPlan'), syncKey: k => synced.push(k) },
    _regeneratePlanForRace: r => { if (w.fail) return null; built.push(r); store.workoutSchedule = JSON.stringify(JSON.parse(store.workoutSchedule).filter(e => e.raceId !== r.id || e.date < day(0)).concat(s('new', r.id, 3))); return {}; } };
  w.window = w; w.fail = fail; vm.createContext(w); vm.runInContext(src('js/your-plan.js'), w);
  events = events || [{ id: 'A', name: 'Lake Ironman', type: 'ironman', date: day(260), priority: 'A', goal: 'pr', planEngine: 'steady', triInputs: { x: 1 } }, { id: 'B', name: 'River 70.3', type: 'halfIronman', date: day(170), priority: 'B' }];
  Object.assign(store, { events: JSON.stringify(events), raceEvents: JSON.stringify(raceEvents), trainingPlan: '[]', completedSessions: JSON.stringify({ 'session-sw-done': {} }), workoutSchedule: JSON.stringify([s('done', 'A', -5), s('missed', 'A', -4), s('next', 'A', 5), s('mine', undefined, 5)]) });
  const get = k => JSON.parse(store[k]);
  return { w, Y: w.YourPlan, store, said, built, synced, race: id => get('events').find(e => e.id === id), ids: () => get('workoutSchedule').map(e => e.id).sort().join(), get };
}

// Change the race: same entry, rebuilt, finished work kept, Build Plan's stale copy dropped.
{ const t = setup({ raceEvents: [{ name: 'Lake Ironman', date: day(260) }] });
  t.Y.saveRace('A', { name: 'Desert Ironman', type: 'ironman', date: day(120), goal: 'pr' });
  assert.deepStrictEqual([t.race('A').name, t.race('A').date, t.race('A').goal, t.race('A').triInputs.x, t.get('events').length], ['Desert Ironman', day(120), 'pr', 1, 2]);
  assert.strictEqual(t.ids(), 'done,mine,missed,new'); assert.strictEqual(t.get('raceEvents').length, 0); assert(t.synced.includes('events')); }
// A new name alone changes no workouts. Goals saved in the old words are still read correctly.
{ const t = setup(); t.Y.saveRace('A', { name: 'X', type: 'ironman', date: day(260), goal: 'pr' }); assert.strictEqual(t.built.length, 0); assert.strictEqual(t.ids(), 'done,mine,missed,next');
  assert.deepStrictEqual([{ runGoal: 'compete' }, { runGoal: 'time' }, { goal: 'pr', runGoal: 'finish' }, {}].map(t.Y.goalOf), ['pr', 'get_faster', 'pr', '']); }
// Two races can't share a day, and a failed rebuild puts everything back.
{ const t = setup(), before = JSON.stringify(t.store); assert.throws(() => t.Y.saveRace('A', { name: 'X', date: day(170), goal: 'pr' }), /already have a race/); assert.strictEqual(JSON.stringify(t.store), before);
  t.w.fail = true; assert.throws(() => t.Y.saveRace('A', { name: 'X', date: day(120), goal: 'pr' }), /nothing was changed/); assert.strictEqual(JSON.stringify(t.store), before);
  t.Y.makeMain('B'); assert.strictEqual(JSON.stringify(t.store), before); assert.strictEqual(t.said.length, 1); }
// Switch the main race: exactly one stays main, and the triathlon answers move with it.
{ const t = setup(); t.Y.makeMain('B'); assert.deepStrictEqual([t.race('A').priority, t.race('B').priority], ['B', 'A']);
  assert.deepStrictEqual([t.race('B').planEngine, t.race('B').triInputs.x, t.race('A').planEngine, t.race('A').triInputs], ['steady', 1, undefined, undefined]); assert.strictEqual(t.built[0].id, 'B'); assert.strictEqual(t.ids(), 'done,mine,new', 'a new main plan clears what was missed on the old one');
  const n = setup(), before = JSON.stringify(n.store); n.w.yes = false; n.Y.makeMain('B'); n.Y.remove('A'); assert.strictEqual(JSON.stringify(n.store), before, 'Cancel changes nothing'); }
// Delete the main race: never builds a plan nobody asked for. The tune-up race waits for a choice.
{ const t = setup(); t.Y.remove('A'); assert.deepStrictEqual([t.get('events').length, t.race('B').priority, t.built.length, t.ids()], [1, 'B', 0, 'done,mine']); assert(/don't have a main race/.test(t.Y.cards())); }
// Unfinished past workouts of an old plan go. Completed, logged, unrelated and future ones stay.
{ const t = setup(); t.store.workouts = JSON.stringify([{ completedSessionId: 'session-sw-logged' }]); t.store.completedSessions = JSON.stringify({ [`session-plan-${day(-2)}-OLD`]: {} });
  const list = [s('old', 'OLD', -1), s('logged', 'OLD', -1), s('own', undefined, -1), s('soon', 'OLD', 2), s('new', 'N', -1)], old = id => id !== 'N';
  assert.strictEqual(t.Y.withoutUnfinished(list, 'workoutSchedule', old).map(e => e.id).join(), 'logged,own,soon,new');
  assert.strictEqual(t.Y.withoutUnfinished([{ date: day(-2), raceId: 'OLD' }, { date: day(-3), raceId: 'OLD' }], 'trainingPlan', old).length, 1);
  assert(/withoutUnfinished\(updates\[k\], k, id => id !== String\(planRace\.id\)\)/.test(src('js/onboarding-v2.js')), 'Build Plan uses it'); }
// Remove a tune-up race: the main plan is rebuilt without it.
{ const t = setup(); t.Y.remove('B'); assert.deepStrictEqual([t.get('events').length, t.built[0].id], [1, 'A']); }
// Race names are typed by people, so they're escaped.
{ const t = setup({ events: [{ id: 'Z', name: '<img src=x>', type: 'ironman', date: day(9), priority: 'A' }] }); assert(!t.Y.cards().includes('<img')); assert(t.Y.cards().includes('Build my workouts') && t.Y.cards().includes('9 days to go')); }
// It's on the page, above everything else, and opening the tab refreshes it.
{ const html = src('index.html'), p = src('js/planner.js'); assert(html.indexOf('id="section-training-inputs"') < html.indexOf('class="bp-cta-stack"')); assert(html.indexOf('js/your-plan.js') < html.indexOf('src="js/planner.js'));
  assert(/function renderRaceEvents\(\) \{[^}]*renderTrainingInputs\(\)/.test(p)); assert(!p.includes('checkARacePromotion')); }
// The goal choices read the same in Change race and Build My Plan.
{ const html = src('index.html'); for (const [id, title, desc] of setup().Y.GOALS) { const i = html.indexOf(`data-race-goal="${id}"`), part = html.slice(i, html.indexOf('</button>', i)); assert(i > 0 && part.includes(`>${title}<`) && part.includes(`>${desc}<`), id); } }
console.log('Your Plan changes, switches and deletes safely.');
