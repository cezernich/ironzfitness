// Strava imports: device only, 7 days at most, gone on disconnect, never shown to a coach.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const { loadHandler } = require('./helpers/edge-handler');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));
const DAY = 86400000, ago = d => new Date(Date.now() - d * DAY).toISOString();
const strava = (n, fetched) => ({ id: 'strava-' + n, stravaId: n, source: 'strava', date: '2026-01-01', name: 'S' + n, ...(fetched ? { stravaFetchedAt: fetched } : {}) });
const own = { id: 'a', date: '2026-01-01', name: 'Mine', stravaUploadId: 77 };

function load(store, { remote = [], invoke } = {}) {
  const calls = [], timers = [], alerts = [], invoked = [], nodes = {};
  const from = table => { const q = { table, op: null }, chain = {
    upsert(v) { q.op = 'upsert'; q.value = v; calls.push(q); return chain; }, delete() { q.op = 'delete'; calls.push(q); return chain; }, select() { return chain; }, eq() { return chain; }, in() { return chain; },
    maybeSingle: async () => ({ data: table === 'strava_tokens' ? { scope: '' } : null }),
    then(ok, no) { return Promise.resolve({ data: table === 'user_data' && !q.op ? remote : [], error: null }).then(ok, no); } }; return chain; };
  const user = { id: 'u1' }, w = { console: { log() {}, warn() {}, error() {} }, navigator: { onLine: true }, addEventListener() {}, CustomEvent: function () {}, URLSearchParams, URL, crypto: require('crypto').webcrypto,
    document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, createElement: () => ({ classList: { remove() {} }, remove() {} }), body: { appendChild() {} } },
    alert: m => alerts.push(m), confirm: () => true, setTimeout: fn => timers.push(fn), clearTimeout: n => { if (n) timers[n - 1] = null; },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }, key: i => Object.keys(store)[i], get length() { return Object.keys(store).length; } },
    supabaseClient: { from, functions: { invoke: async (n, o) => { invoked.push(n); return invoke(n, o); } }, auth: { getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: { user, access_token: 'tok' } } }), refreshSession: async () => ({ data: {} }) } } };
  w.window = w; vm.createContext(w);
  vm.runInContext([src('js/strava-data.js'), src('js/db.js'), 'window.DB = DB;', src('js/strava-integration.js')].join('\n;'), w);
  return { w, calls, alerts, invoked, flush: async () => { for (let i = 0; i < timers.length; i++) if (timers[i]) await timers[i](); } };
}
const names = store => JSON.parse(store.workouts).map(w => w.name);

(async () => {
  // 1. Expired and unstamped imports are gone as soon as the app loads.
  let store = { workouts: JSON.stringify([strava(1, ago(1)), strava(2, ago(8)), strava(3), own]),
    completedSessions: JSON.stringify({ 'session-log-strava-1': { source: 'strava' }, 'session-log-strava-2': { source: 'strava' }, mine: { workoutId: 'a' } }) };
  let t = load(store);
  assert.deepStrictEqual(names(store), ['S1', 'Mine']);
  assert.deepStrictEqual(Object.keys(JSON.parse(store.completedSessions)).sort(), ['mine', 'session-log-strava-1']);

  // 2. No write path sends imports to the account.
  t.w.DB.syncWorkouts(); t.w.DB.syncKey('completedSessions');
  await t.flush(); await t.w.DB.flushSingleWorkout(strava(9, ago(0))); await t.w.DB.migrateLocalStorage();
  const sent = JSON.stringify(t.calls.filter(c => c.op === 'upsert').map(c => c.value));
  assert(sent.includes('Mine'), 'own workouts still sync');
  assert(!/strava-\d|"S\d"|"source":"strava"/.test(sent), 'imports are never uploaded');

  // 3. Pulling the account's copy keeps this device's imports and drops any old uploaded ones.
  t = load(store, { remote: [{ data_key: 'workouts', data_value: [strava(5), { id: 'b', name: 'Other device' }] }, { data_key: 'completedSessions', data_value: { x: {}, 'session-log-strava-5': { source: 'strava' } } }] });
  await t.w.DB.refreshAllKeys();
  assert.deepStrictEqual(names(store), ['S1', 'Other device']);
  assert.deepStrictEqual(Object.keys(JSON.parse(store.completedSessions)).sort(), ['session-log-strava-1', 'x']);

  // 4. A sync replaces imports, skips our own uploads, and respects a delete.
  store = { workouts: JSON.stringify([strava(1, ago(1)), strava(2, ago(1)), own]) };
  const act = id => ({ id, name: 'New' + id, type: 'Run', start_date_local: '2026-01-02T07:00:00Z', moving_time: 1800, distance: 5000 });
  let reply = { synced: 3, activities: [act(2), act(3), act(77)] };
  t = load(store, { invoke: async () => ({ data: reply }) });
  t.w.StravaData.hide([strava(3)]);
  await t.w.autoSyncStrava();
  assert.deepStrictEqual(names(store), ['New2', 'Mine']);
  assert(JSON.parse(store.workouts)[0].stravaFetchedAt);
  await t.w.autoSyncStrava();
  assert.strictEqual(t.invoked.length, 1, 'auto sync runs once a day');
  reply = undefined; await t.w.syncStravaNow({ silent: true });
  assert.deepStrictEqual(names(store), ['New2', 'Mine'], 'a bad reply changes nothing');
  reply = { synced: 0, activities: [] }; await t.w.syncStravaNow({ silent: true });
  assert.deepStrictEqual(names(store), ['Mine'], 'activities deleted on Strava go too');

  // 5. Disconnect clears the device only once the server has finished.
  store = { workouts: JSON.stringify([strava(1, ago(1)), own]) };
  let result = { error: new Error('down') };
  t = load(store, { invoke: async () => result });
  await t.w.disconnectStrava(); assert.deepStrictEqual(names(store), ['S1', 'Mine']); assert(/still connected/.test(t.alerts[0]));
  result = { data: { ok: true, revoked: false } };
  await t.w.disconnectStrava(); assert.deepStrictEqual(names(store), ['Mine']); assert(/did not confirm/.test(t.alerts[1]));

  // 6. The edge function: verified user, revoke, purge, then tokens.
  async function call({ user = { id: 'u1' }, token = { refresh_token: 'r&1' }, revoke = 200, purgeErr = null } = {}) {
    const log = [];
    const admin = { auth: { getUser: async () => ({ data: { user } }) },
      rpc: async (n, a) => { log.push([n, plain(a)]); return { error: purgeErr }; },
      from: tb => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: token }) }) }), delete: () => ({ eq: async (k, v) => { log.push(['delete', tb, k, v]); return { error: null }; } }) }) };
    const h = loadHandler('strava-disconnect', { STRAVA_CLIENT_ID: 'id', STRAVA_CLIENT_SECRET: 'sec', createClient: () => admin, btoa, URLSearchParams, console: { warn() {} },
      fetch: async (url, o) => { log.push([url, o.headers.Authorization, String(o.body)]); if (!revoke) throw new Error('offline'); return new Response(null, { status: revoke }); } });
    const res = await h(new Request('https://x.invalid', { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: '{"user_id":"victim"}' }));
    return { status: res.status, body: await res.json(), log };
  }
  let r = await call();
  assert.deepStrictEqual(r.body, { ok: true, revoked: true });
  assert.deepStrictEqual(r.log, [
    ['https://www.strava.com/oauth/revoke', 'Basic ' + btoa('id:sec'), 'token=r%261&token_type_hint=refresh_token'],
    ['purge_user_strava_data', { p_user_id: 'u1' }], ['delete', 'strava_tokens', 'user_id', 'u1']]);
  for (const revoke of [503, 0]) { r = await call({ revoke }); assert.deepStrictEqual(r.body, { ok: true, revoked: false }); assert.strictEqual(r.log.length, 3); }
  r = await call({ purgeErr: { message: 'x' } }); assert.strictEqual(r.status, 500); assert(!r.log.some(l => l[0] === 'delete'), 'tokens stay so the user can retry');
  r = await call({ user: null }); assert.strictEqual(r.status, 401); assert.strictEqual(r.log.length, 0);

  // 7. Nothing stores activities on the server, and coach views never accept them.
  for (const fn of ['strava-sync', 'strava-upload', 'strava-callback']) assert(!src(`supabase/functions/${fn}/index.ts`).includes('from("strava_activities")'), fn);
  assert(!/source\s*!==\s*"strava"/.test(src('js/coach-portal.js')));
  for (const f of ['js/coach-client-detail.js', 'supabase/functions/coach-daily-digest/index.ts']) assert(src(f).includes('source.is.null,source.neq.strava'), f);
  console.log('Strava data stays on the device, expires, and is removed on disconnect.');
})().catch(e => { console.error(e); process.exit(1); });
