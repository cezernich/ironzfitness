// Build Plan questions: every button works, and every answer changes the plan it feeds.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), html = src('index.html'), js = src('js/onboarding-v2.js');

function load() {
  const nodes = {}, store = {};
  const node = id => nodes[id] = nodes[id] || { id, style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, appendChild() {}, insertBefore() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => node('overlay') };
  const w = { console: { log() {}, warn() {}, error() {} }, ICONS: {}, setTimeout() {}, clearTimeout() {}, alert() {},
    localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: node, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ set textContent(v) { this.innerHTML = String(v); } }), body: node('body'), addEventListener() {} } };
  w.window = w; vm.createContext(w); vm.runInContext(src('js/plan-session-distribution.js'), w); vm.runInContext(js, w);
  return { ob: w.OnboardingV2, w, store };
}

// Every handler named in the Build Plan markup exists, and every screen the code opens is on the page.
{ const from = html.indexOf('id="bp-v2-overlay"'), to = html.indexOf('id="bp-v2-done"'), { ob } = load(); assert(from > 0 && to > from);
  const used = new Set([...html.slice(from, to).matchAll(/OnboardingV2\.(\w+)/g)].map(m => m[1]));
  for (const name of used) assert.strictEqual(typeof ob[name], 'function', `index.html calls OnboardingV2.${name}, which does not exist`);
  for (const m of js.matchAll(/goTo\("(bp-v2-[\w-]+)"\)/g)) assert(html.includes(`id="${m[1]}"`), `goTo("${m[1]}") has no screen`); }

// The first question is race or no race.
assert(/function openBuildPlan\(\)[\s\S]{0,900}goTo\("bp-v2-0"\)/.test(js));
{ const { ob } = load(); ob._chooseRace(true); assert.deepStrictEqual([...ob._state.trainingGoals], ['race']); assert.strictEqual(ob._state.currentScreen, 'bp-v2-3-race');
  ob._state.currentRace.date = '2027-09-12'; ob._chooseRace(false); assert.strictEqual(ob._state.trainingGoals.length, 0); assert.strictEqual(ob._state.currentRace.date, ''); assert.strictEqual(ob._state.currentScreen, 'bp-v2-1'); }

const week = (sports, set) => { const { ob } = load(); ob._chooseRace(false); ob._state.selectedSports = sports; if (set) set(ob._state); ob._renderSchedule(); return Object.values(ob._state.schedule).map(d => [...d]); };
const count = (w, re) => w.flat().filter(c => re.test(c)).length;
// Strength days asked for are strength days given.
for (const n of [1, 2, 3, 4, 5]) assert.strictEqual(count(week(['strength'], s => { s.strengthSetup.sessionsPerWeek = n; s.planDetails.daysPerWeek = '5'; }), /^strength/), n, `${n} strength days`);
for (const n of [1, 2, 3]) assert.strictEqual(count(week(['run', 'strength'], s => { s.strengthSetup.sessionsPerWeek = n; }), /^strength/), n, `${n} strength days with running`);
// No race: no brick, and no more days than asked for.
for (const days of [3, 4, 5, 6]) { const w = week(['swim', 'bike', 'run'], s => { s.planDetails.daysPerWeek = String(days); }); assert.strictEqual(count(w, /^brick/), 0, 'no brick without a race'); assert.strictEqual(w.filter(d => d.some(c => c !== 'rest')).length, days, `${days} training days`); }

// Race plans keep strength at the athlete's number.
{ const p = src('js/planner.js'), i = p.indexOf('function _capStrengthToAnswer('), store = {}, w = { localStorage: { getItem: k => store[k] || null } }; vm.createContext(w);
  vm.runInContext(p.slice(i, p.indexOf('\n}\n', i) + 3), w);
  const run = (race) => { const e = []; for (let d = 4; d <= 17; d++) e.push({ date: `2027-01-${String(d).padStart(2, '0')}`, discipline: d % 2 ? 'run' : 'strength' }); w._capStrengthToAnswer(e, race); return [e.filter(x => x.discipline === 'strength').length, e.filter(x => x.discipline === 'run').length]; };
  const t = n => ({ preferences: { weeklyTemplate: { mon: ['run', ...Array(n).fill('strength-full')], tue: [] } } });
  assert.deepStrictEqual([run(t(0)), run(t(1)), run(t(2)), run({})], [[0, 7], [2, 7], [4, 7], [7, 7]]);
  store.strengthSetup = '{"sessionsPerWeek":1}'; assert.deepStrictEqual(run({}), [2, 7]); }
console.log('Build Plan questions hold.');
