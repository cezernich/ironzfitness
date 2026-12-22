// "Welcome Back" is for people with nothing planned. With a plan, the plan is the way back in.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function prompt(data) {
  const store = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)]));
  const w = { console, localStorage: { getItem: k => k in store ? store[k] : null }, getTodayString: () => day(0), escHtml: String }; w.window = w; vm.createContext(w);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/adherence.js'), 'utf8'), w);
  const p = w.getAdherencePrompt(); return p && p.type;
}
const s = n => ({ id: 's' + n, date: day(n), sessionName: 'Easy Run' }), idle = [{ date: day(-10) }];
assert.strictEqual(prompt({ workouts: idle }), 'welcome-back', 'nothing planned');
assert.strictEqual(prompt({ workouts: idle, workoutSchedule: [s(30)] }), 'welcome-back', 'plan is weeks away');
assert.strictEqual(prompt({ workouts: idle, workoutSchedule: [s(0)] }), null, 'workout today');
assert.strictEqual(prompt({ workouts: idle, trainingPlan: [s(0)] }), null, 'workout today from the older planner');
assert.strictEqual(prompt({ workouts: idle, workoutSchedule: [s(1)] }), null, 'rest day inside a plan');
assert.strictEqual(prompt({ workouts: idle, workoutSchedule: [s(-4), s(-3), s(-2), s(0)] }), null, 'no "squeeze it in" offer in its place');
assert.strictEqual(prompt({ meals: [{ date: day(0) }], workoutSchedule: [s(-3), s(-2), s(0)] }), 'reschedule', 'active athletes still get the reschedule card');
console.log('Welcome Back stays out of the way of a plan.');
