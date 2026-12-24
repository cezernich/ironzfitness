// Strava data must never reach an AI prompt (Strava API Policy 5.3).
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

(async () => {
  // Run the real "quick comeback workout" and capture the prompt it sends.
  const store = {
    profile: '{"sport":"running"}',
    workouts: JSON.stringify([
      { id: 'strava-1', stravaId: 1, source: 'strava', date: '2026-01-03', type: 'running', name: 'SECRET_IMPORT' },
      { id: 'strava-2', date: '2026-01-03', type: 'running', name: 'SECRET_BY_ID' },
      { id: 'a', date: '2026-01-02', type: 'running', name: 'Own run', stravaUploadId: 9 },
    ]),
  };
  const prompts = [];
  const w = {
    console: { log() {}, warn() {}, error() {} }, alert() {}, setTimeout() {},
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: () => null, querySelector: () => null, addEventListener() {} },
    getTodayString: () => '2026-01-05', generateId: () => 'x',
    callAI: async o => { prompts.push(JSON.stringify(o)); throw new Error('stop here'); },
  };
  w.window = w; vm.createContext(w);
  vm.runInContext(src('js/strava-data.js') + '\n' + src('js/adherence.js'), w);
  await w.generateQuickWorkout({ textContent: '', disabled: false });
  assert.strictEqual(prompts.length, 1);
  assert(!prompts[0].includes('SECRET'), 'Strava imports stay out of the prompt');
  assert(prompts[0].includes('Own run'), 'IronZ workouts are still used, even ones shared to Strava');

  // Any file that calls AI and reads workout history must filter it. Files
  // listed here read history for other features only; recheck before adding.
  const reviewed = new Set(['js/calendar.js', 'js/workouts.js']);
  for (const f of fs.readdirSync(path.join(__dirname, '../js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)) {
    const s = src(f);
    if (/\bcall(AI|AskIronZ)\(/.test(s) && /getItem\(["']workouts["']\)|loadWorkouts\(|_safeJSON\(["']workouts["']\)/.test(s) && !reviewed.has(f)) {
      assert(s.includes('StravaData.withoutStrava('), f + ' must filter Strava data before calling AI');
    }
  }
  const html = src('index.html');
  assert(html.indexOf('js/strava-data.js') > 0 && html.indexOf('js/strava-data.js') < html.indexOf('js/db.js'), 'loads first');
  assert(!src('js/strava-integration.js').includes('we never post to your Strava account'));
  console.log('Strava data stays out of AI prompts.');
})().catch(e => { console.error(e); process.exit(1); });
