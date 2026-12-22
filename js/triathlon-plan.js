// Connects the triathlon engine to the app: reads the athlete, builds the plan, turns it into calendar sessions.
// Training decisions live in js/triathlon-engine.js and triathlon-rules.json. This file only translates.
//
// Rollout: only races stamped with planEngine "steady" use it, and only admin accounts can create one.
// Plans built before this existed are never stamped, so they are never touched.
(function (root) {
  'use strict';
  const ENGINE = 'steady', TRI = ['sprint', 'olympic', 'halfIronman', 'ironman'];
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], sum = a => a.reduce((x, y) => x + y, 0);
  const read = (k, f) => { try { const v = JSON.parse(root.localStorage.getItem(k)); return v == null ? f : v; } catch { return f; } };
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => ymd(new Date());
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const seconds = v => { if (typeof v === 'number') return v; const p = String(v || '').split(':').map(Number); return p.length > 1 && p.every(Number.isFinite) ? p.reduce((t, n) => t * 60 + n, 0) : 0; };

  const enabled = () => root._userRole === 'admin' && !!root.TriathlonEngine && !!root.TRIATHLON_RULES;
  const isTriathlon = type => TRI.includes(type);
  const handles = race => !!race && race.planEngine === ENGINE;

  // ---- Athlete ----
  function fiveKSeconds(run) {
    if (!run) return null;
    const M = { mile: 1609.344, '1mile': 1609.344, '5k': 5000, '10k': 10000, halfmarathon: 21097.5, half: 21097.5, marathon: 42195 };
    const m = M[String(run.referenceDist || '').toLowerCase().replace(/[\s-]+/g, '')], t = seconds(run.referenceTime);
    if (m && t) return Math.round(t * Math.pow(5000 / m, 1.06)); // standard race-time conversion
    const th = seconds(run.thresholdPace); // per mile; 5K pace is roughly 6% faster than threshold
    return th ? Math.round(th / 1.06 * 3.10686) : null;
  }
  function readAthlete() {
    const p = read('profile', {}), z = read('trainingZones', {}), a = {};
    let age = parseInt(p.age, 10);
    if (p.birthday) { const b = new Date(p.birthday + 'T00:00:00'), n = new Date(); if (!isNaN(b)) age = n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0); }
    if (age > 0) a.age = age;
    const g = String(p.gender || '').toLowerCase(); if (g === 'male' || g === 'female') a.sex = g;
    const w = parseFloat(p.weight); if (w > 0) a.weightKg = p.weightUnit === 'kg' ? w : w * 0.453592;
    const ftp = parseFloat((z.biking || {}).ftp); if (ftp > 0) a.ftp = ftp;
    const sw = z.swimming || {}, css = parseFloat(sw.css || sw.cssPace || sw.tPaceSec); if (css > 0) a.cssSecPer100 = css;
    const k5 = fiveKSeconds(z.running); if (k5) a.run5kSec = k5;
    // When each number was last tested. Left out when unknown.
    const last = p.last_test || {}, on = (zone, sport) => [zone && (zone.testedAt || zone.calculatedAt || zone.updatedAt || zone.lastUpdated), last.sport === sport && last.recorded_at].filter(Boolean).map(d => String(d).slice(0, 10)).sort().pop();
    const tested = {}; [['swim', z.swimming], ['bike', z.biking], ['run', z.running]].forEach(([s, zone]) => { const d = on(zone, s); if (d) tested[s] = d; });
    if (Object.keys(tested).length) a.testedOn = tested;
    return a;
  }

  const secondaryRaces = race => read('events', []).filter(e => e && e.id !== race.id && e.date && e.date !== race.date && String(e.priority || 'A').toUpperCase() === 'B').map(e => ({ date: e.date, type: e.type, name: e.name }));

  function plan(race) {
    if (!root.TriathlonEngine || !root.TRIATHLON_RULES || !root.TriathlonWorkouts) throw new Error('The triathlon planner did not load. Reload the app and try again.');
    const i = race.triInputs || {};
    return root.TriathlonWorkouts.planRuns(root.TriathlonEngine.generate({
      raceType: race.type, raceDate: race.date, goal: race.goal || 'get_faster', startDate: i.startDate || today(),
      currentWeeklyHours: i.weeklyHours, currentBySport: i.bySport, breaks: i.timeOff, bRaces: secondaryRaces(race), recentLongRide: i.longRideMin, recentLongRun: i.longRunMin, maxWeeklyHours: i.maxHours,
      days: i.days, longRideDay: i.longRideDay, longRunDay: i.longRunDay, athlete: i.athlete || readAthlete(),
    }, root.TRIATHLON_RULES), root.TRIATHLON_RULES);
  }

  // ---- Workouts ----
  // Runs use the named workouts in js/triathlon-workouts.js. Swim and bike still use basic sets: total time and hard minutes match the plan.
  const SPORT = { swim: ['Swim', 'swimming'], bike: ['Ride', 'cycling'], run: ['Run', 'running'] };
  const TEXT = {
    warm: { swim: 'Easy swimming with a few drills', bike: 'Easy spin, build cadence gradually', run: 'Easy jog, loosen up' },
    easy: { swim: 'Smooth, relaxed swimming', bike: 'Steady and easy. You should be able to talk.', run: 'Easy, conversational pace' },
    cool: { swim: 'Easy swimming', bike: 'Easy spin', run: 'Easy jog or walk' },
    3: { swim: 'Steady: strong and controlled, a little slower than CSS', bike: 'Steady: strong but controlled', run: 'Steady: comfortably hard' },
    4: { swim: 'CSS pace', bike: 'Threshold: hard but repeatable', run: 'Threshold: hard but repeatable' },
    5: { swim: 'Faster than CSS', bike: 'Very hard, hold form', run: 'Very hard, hold form' },
  };
  // Target numbers for a zone, from the athlete's own zones. Empty when that sport hasn't been tested.
  const clock = sec => Math.floor(sec / 60) + ':' + pad(Math.round(sec % 60));
  function targetText(Z, sport, zone) {
    const b = Z && Z[sport] && Z[sport][zone - 1];
    if (!b) return '';
    if (sport === 'bike') return b.hi == null ? `over ${b.lo - 1} W` : b.lo == null ? `under ${b.hi} W` : `${b.lo}-${b.hi} W`;
    const u = sport === 'run' ? '/mi' : '/100m'; // pace: lo is the slower edge, and Z1 and Z6 are open-ended
    return b.lo == null ? `slower than ${clock(b.hi)}${u}` : b.hi == null ? `faster than ${clock(b.lo)}${u}` : `${clock(b.hi)}-${clock(b.lo)}${u}`;
  }
  // Adds each step's target. The calendar shows it next to the zone.
  const withTargets = (steps, sport, Z) => Z ? steps.map(x => { const t = x.zone && !x.byFeel && targetText(Z, sport, x.zone); return t ? Object.assign({}, x, { target: t }) : x; }) : steps;
  function zonesFor(race) { return root.TriathlonEngine.zones((race.triInputs || {}).athlete || readAthlete(), root.TRIATHLON_RULES); }

  function reps(total, len, rest, zone, sport) {
    const n = Math.max(1, Math.round(total / len)), each = Math.max(1, Math.round(total / n));
    return Object.assign({ type: 'main', duration: each, zone, label: TEXT[zone][sport] }, n > 1 ? { reps: n, rest } : {});
  }
  const stepMin = s => s.duration * (s.reps || 1) + (s.rest || 0) * Math.max(0, (s.reps || 1) - 1);
  function easySteps(sport, min) {
    if (min < 20) return [{ type: 'main', duration: min, zone: 2, label: TEXT.easy[sport] }];
    return [{ type: 'warmup', duration: 5, zone: 1, label: TEXT.warm[sport] }, { type: 'main', duration: min - 10, zone: 2, label: TEXT.easy[sport] }, { type: 'cooldown', duration: 5, zone: 1, label: TEXT.cool[sport] }];
  }
  function workout(s, moderateShare) {
    const sp = s.sport, noun = SPORT[sp][0];
    if (s.type === 'test') {
      const t = root.getSessionTemplate && root.getSessionTemplate(sp, 'test', 1);
      if (t) return { name: t.name, duration: t.duration, steps: t.steps, load: 'test', test: { swim: 'SWIM_CSS', bike: 'BIKE_FTP_20', run: 'RUN_5K_TT' }[sp] };
    }
    if (s.type === 'openers' || s.type === 'shakeout') return { name: (s.type === 'openers' ? 'Race Week ' : 'Shakeout ') + noun, duration: s.min, load: 'easy', steps: easySteps(sp, s.min).map(x => x.zone === 2 && s.type === 'openers' ? Object.assign({}, x, { label: TEXT.easy[sp] + ' Add 4 short pickups of 30 seconds.' }) : x) };
    if (s.workout) return { name: s.workout.name, duration: s.min, steps: s.workout.steps, load: s.workout.load };
    const kind = s.type === 'long' ? 'Long ' + noun : s.type === 'brick' ? 'Run Off the Bike' : 'Easy ' + noun + (s.strides ? ' with Strides' : '');
    if (!s.hard || s.hard < 5) return { name: kind, duration: s.min, load: s.type === 'long' ? 'long' : 'easy', steps: sp === 'run' ? root.TriathlonWorkouts.easyRun(s, root.TRIATHLON_RULES) : easySteps(sp, s.min) };
    let mod = Math.round(s.hard * (s.type === 'long' ? 1 : moderateShare)), high = s.hard - mod;
    if (high < 6) { mod = s.hard; high = 0; } else if (mod < 8) { high = s.hard; mod = 0; }
    const L = { swim: { m: 5, r: 0.5 }, bike: { m: 15, r: 3 }, run: { m: 10, r: 2 } }[sp];
    const H = high > 16 ? { swim: [3, 4], bike: [8, 4], run: [6, 4] }[sp] : { swim: [2, 5], bike: [4, 5], run: [3, 5] }[sp];
    let main = [], warm, cool, fill, rest = 1;
    for (; rest >= 0.25; rest -= 0.25) { // shorten recoveries before anything else if time is tight
      const gap = v => sp === 'swim' ? v : Math.max(1, Math.round(v * rest));
      main = []; if (high) main.push(reps(high, H[0], gap(L.r), H[1], sp)); if (mod) main.push(reps(mod, L.m, gap(L.r), 3, sp));
      const used = sum(main.map(stepMin)); warm = Math.min(12, Math.max(5, Math.round((s.min - used) * 0.4))); cool = 5; fill = s.min - used - warm - cool;
      if (fill >= 0) break;
    }
    if (fill < 0) { // very short session: one unbroken block between warm-up and cool-down
      const spare = s.min - s.hard; cool = Math.max(2, Math.round(spare * 0.35)); warm = Math.max(2, spare - cool); fill = 0;
      main = [{ type: 'main', duration: s.hard, zone: high > mod ? 4 : 3, label: TEXT[high > mod ? 4 : 3][sp] }];
    }
    const between = fill >= 3 ? [{ type: 'main', duration: Math.round(fill), zone: 2, label: TEXT.easy[sp] }] : [];
    if (fill > 0 && fill < 3) warm += Math.round(fill);
    const steps = [{ type: 'warmup', duration: warm, zone: 1, label: TEXT.warm[sp] }].concat(s.type === 'long' ? between.concat(main) : main.concat(between), [{ type: 'cooldown', duration: cool, zone: 1, label: TEXT.cool[sp] }]);
    const name = s.type === 'long' ? 'Long Ride with Steady Blocks' : (high > mod ? (H[1] === 5 ? 'Hard ' : 'Threshold ') : 'Tempo ') + noun;
    return { name, duration: s.min, steps, load: s.type === 'long' ? 'long' : high > mod ? 'hard' : 'moderate' };
  }

  // ---- Calendar sessions ----
  const PHASE = { maintenance: 'Maintenance', build: 'Build', peak: 'Peak', taper: 'Taper' };
  function entriesFor(race, built) {
    const from = [today(), (race.triInputs || {}).startDate || today()].sort()[1], out = [];
    const lifts = Math.max(0, parseInt((race.triInputs || {}).strengthPerWeek, 10) || 0), Z = zonesFor(race); let liftNo = 0;
    built.weeks.forEach(k => {
      const share = k.moderateShare, phase = k.raceWeek ? 'Race Week' : PHASE[k.phase];
      const base = (day, n) => ({ id: `steady-${race.id}-${addDays(k.start, DAYS.indexOf(day))}-${n}`, date: addDays(k.start, DAYS.indexOf(day)), raceId: race.id, planId: 'steady-' + race.id, source: 'onboarding_v2', planEngine: ENGINE, rulesVersion: built.rulesVersion, phase, weekNumber: k.week });
      k.sessions.filter(s => s.type !== 'race').forEach(s => {
        const e = base(s.day, s.sport + '-' + s.type);
        const w = workout(s, share);
        Object.assign(e, { type: SPORT[s.sport][1], discipline: s.sport, load: w.load, sessionName: w.name, duration: w.duration, templateWorkout: { name: w.name, duration: w.duration, steps: withTargets(w.steps, s.sport, Z) } });
        if (s.trip) e.trip = s.trip;
        if (w.test) { e.isThresholdTest = true; e.thresholdTestType = w.test; }
        out.push(e);
      });
      // Strength goes on hard days so easy days stay easy.
      const hard = s => s.sport !== 'swim' && (s.hard > 0 || s.type === 'test') && s.type !== 'long';
      const liftDays = [...new Set(k.sessions.filter(s => hard(s) && s.sport === 'bike').concat(k.sessions.filter(hard)).map(s => s.day))].filter(d => !k.noStrength.includes(d)).slice(0, k.raceWeek ? 0 : Math.min(lifts, k.strength));
      liftDays.forEach(day => {
        const e = base(day, 'strength');
        const b = root._buildStrengthForPlan(++liftNo, PHASE[k.phase]);
        out.push(Object.assign(e, { type: 'weightlifting', discipline: 'strength', load: 'moderate', sessionName: b.name, duration: b.duration, exercises: b.exercises }));
      });
    });
    return out.filter(e => e.date >= from && e.date < race.date);
  }

  const raceEntry = race => ({ date: race.date, raceId: race.id, phase: 'Race', weekNumber: null, discipline: 'race', load: 'race', planEngine: ENGINE, sessionName: (race.name || 'Race') + ' - RACE DAY' });

  // Replacement for both stores. Keeps history, and clears future sessions from this race and any it replaces.
  function replacement(race, stores) {
    const built = plan(race), sessions = entriesFor(race, built), now = today();
    if (!sessions.length) throw new Error('No training sessions were generated. Check the race date and training days.');
    const gone = new Set([race.id].concat(race.supersedes || []).map(String));
    const keep = e => e && (e.date < now || !gone.has(String(e.raceId)));
    const schedule = (stores.schedule || []).filter(keep), ids = new Set(schedule.map(e => e.id));
    return { workoutSchedule: schedule.concat(sessions.filter(e => !ids.has(e.id))), trainingPlan: (stores.trainingPlan || []).filter(keep).concat([raceEntry(race)]) };
  }

  // ---- Preview ----
  const hm = m => Math.floor(m / 60) + ':' + pad(Math.round(m % 60)), esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // `from` leaves out days that are already over when the plan starts midweek.
  function weekHtml(k, from) {
    const share = k.moderateShare;
    return '<div class="ob-v2-week-preview">' + DAYS.filter((d, i) => !from || addDays(k.start, i) >= from).map(d => {
      const list = k.sessions.filter(s => s.day === d);
      const chips = list.map(s => s.type === 'race' ? '<div class="ob-v2-mini-wk ob-v2-mini-race">RACE DAY</div>' : (w => `<div class="ob-v2-mini-wk ob-v2-mini-${s.sport}">${esc(w.name)} · ${w.duration} min</div>`)(workout(s, share))).join('');
      return `<div class="ob-v2-week-day-row"><div class="ob-v2-week-day-label">${d}</div><div class="ob-v2-week-day-workouts">${chips || '<div class="ob-v2-mini-wk ob-v2-mini-rest">Rest</div>'}</div></div>`;
    }).join('') + '</div>';
  }
  // How many days a week to suggest: depends on the athlete's level and goal.
  function defaultDays(race) {
    const R = root.TRIATHLON_RULES, level = root.TriathlonEngine.scoreAthlete((race.triInputs || {}).athlete || readAthlete(), R).level;
    return R.trainingDays.default[level][race.goal || 'get_faster'] || 6;
  }
  const LEVEL = { lighter: ['Train less', 'About a third less than normal, with a little harder work.'], rest: ['Rest week', 'Short, easy sessions only. No long or hard workouts.'], off: ['Completely off', 'No training.'] };
  const nice = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  function aroundHtml(race) {
    const now = today(), trips = ((race.triInputs || {}).timeOff || []).filter(t => t.end >= now).map(t => [t.start, t.name || 'Time off', `${nice(t.start)} to ${nice(t.end)} · ${LEVEL[t.level][0]}`]);
    const races = secondaryRaces(race).filter(r => r.date >= now).map(r => [r.date, r.name || 'Race', `${nice(r.date)} · Easier before and after`]);
    return trips.concat(races).sort((a, b) => a[0] < b[0] ? -1 : 1).map(r => `<div class="ob-v2-week-day-row"><div class="ob-v2-week-day-label" style="min-width:104px">${esc(r[1])}</div><div class="ob-v2-week-day-workouts">${esc(r[2])}</div></div>`).join('');
  }
  // Race-day pacing for this race and level, in the athlete's own numbers when they have them.
  function raceTargetsHtml(race, p) {
    const E = root.TriathlonEngine, R = root.TRIATHLON_RULES, a = (race.triInputs || {}).athlete || readAthlete();
    const t = E.raceTargets(race.type, p.input.level, a, R), Z = E.zones(a, R);
    if (!t) return '';
    const zn = r => r[0] === r[1] ? 'Z' + r[0] : `Z${r[0]}-${r[1]}`, pct = x => Math.round(x * 100);
    const pace = (s, r) => { const b = Z[s]; return b ? ` (${clock(b[r[1] - 1].hi)}-${clock(b[r[0] - 1].lo)}${s === 'run' ? '/mi' : '/100m'})` : ''; };
    const lines = [`Swim ${zn(t.swim.zones)}${pace('swim', t.swim.zones)}`,
      `Bike ${pct(t.bike.pctFtp[0])}-${pct(t.bike.pctFtp[1])}% of FTP${t.bike.watts ? ` (${t.bike.watts[0]}-${t.bike.watts[1]} W)` : ''}`,
      `Run ${zn(t.run.zones)}${pace('run', t.run.zones)}`];
    return `<div class="ob-v2-section-label">Race-day targets</div><p class="ob-v2-subtitle">${lines.map(esc).join('. ')}. Your zones update after each test.</p>`;
  }
  function firstWeekHtml(race, p) {
    const k = p.weeks[0], from = [today(), (race.triInputs || {}).startDate || today()].sort()[1];
    if (from <= k.start) return `<div class="ob-v2-section-label">Week 1 · ${k.hours} hours</div>` + weekHtml(k);
    const min = sum(k.sessions.filter(s => s.type !== 'race' && addDays(k.start, DAYS.indexOf(s.day)) >= from).map(s => workout(s, k.moderateShare).duration));
    return `<div class="ob-v2-section-label">Week 1, starting ${nice(from)} · ${+(min / 60).toFixed(1)} hours</div>` + weekHtml(k, from);
  }
  function previewHtml(race) {
    const p = plan(race), load = p.weeks.filter(k => k.kind === 'load'), top = load.reduce((a, k) => k.hours >= a.hours ? k : a, load[0]);
    const row = ph => { const w = p.weeks.filter(k => k.phase === ph); if (!w.length) return ''; const h = w.filter(k => k.kind !== 'recovery' && !k.raceWeek).map(k => k.hours); const lo = Math.min(...h), hi = Math.max(...h);
      return `<div class="ob-v2-week-day-row"><div class="ob-v2-week-day-label" style="min-width:104px">${PHASE[ph]}</div><div class="ob-v2-week-day-workouts">${w.length} week${w.length > 1 ? 's' : ''} · ${lo === hi ? lo : ph === 'taper' ? hi + ' down to ' + lo : lo + ' to ' + hi} hours a week</div></div>`; };
    const s = p.athlete.scores, name = { swim: 'Swim', bike: 'Bike', run: 'Run' };
    const flags = p.flags.map(f => f.code === 'DEFAULT_START' ? 'You skipped some training history, so we used a cautious starting point for: ' + f.msg.split(': ')[1] + '.' : f.msg);
    return '<div class="ob-v2-section-label">Your plan at a glance</div><div class="ob-v2-week-preview">' + Object.keys(PHASE).map(row).join('') + '</div>' +
      `<p class="ob-v2-subtitle">Biggest week: ${top.hours} hours. Longest ride: ${hm(Math.max(...p.weeks.map(k => k.longRide)))}. Longest run: ${hm(Math.max(...p.weeks.map(k => k.longRun)))}. About 80% of your training is easy, and every third or fourth week is lighter.</p>` +
      `<p class="ob-v2-subtitle">Your level: ${esc(p.input.level)}. ` + ['swim', 'bike', 'run'].map(k => name[k] + ' ' + (s[k] == null ? 'not tested yet' : s[k] + '/99')).join(', ') + '.' + (p.weakSport ? ` ${name[p.weakSport.sport]} gets extra attention because it trails your other sports.` : '') + '</p>' +
      raceTargetsHtml(race, p) +
      (p.weeks.some(k => k.tripDays || k.bRace) ? '<div class="ob-v2-section-label">Planned around</div><div class="ob-v2-week-preview">' + aroundHtml(race) + '</div>' : '') +
      flags.map(f => `<div class="ob-v2-callout ob-v2-callout--warning">${esc(f)}</div>`).join('') +
      firstWeekHtml(race, p) + `<div class="ob-v2-section-label">Biggest week · ${top.hours} hours</div>` + weekHtml(top);
  }
  function sampleSchedule(race) {
    const k = plan(race).weeks.find(w => w.kind === 'load'), out = {};
    DAYS.forEach(d => { out[d.toLowerCase()] = [...new Set(k.sessions.filter(s => s.day === d).map(s => s.sport))]; });
    return out;
  }

  const api = { ENGINE, enabled, isTriathlon, handles, readAthlete, plan, workout, stepMin, entriesFor, raceEntry, replacement, previewHtml, sampleSchedule, today, defaultDays, targetText, zonesFor, LEVEL, esc, nice };
  root.TriathlonPlan = api; if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
