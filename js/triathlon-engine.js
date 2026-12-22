// IronZ triathlon planning stage. Method: sources-of-truth/triathlon/TRIATHLON_METHOD.md
// Called only through js/triathlon-plan.js, which also controls who can use it.
// Every number comes from triathlon-rules.json, passed in as R. Do not hard-code training values here.
// Pure: same input + rules = same plan. No clock, storage, network or AI.
(function (root) {
  'use strict';
  const DAY = 86400000, SPORTS = ['swim', 'bike', 'run'];
  const ms = s => Date.parse(s + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10);
  const monday = t => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
  const r5 = m => Math.round(m / 5) * 5, sum = a => a.reduce((x, y) => x + y, 0);

  // Blocks are 3 or 4 weeks (2-3 load + 1 recovery). The last block runs straight into the taper.
  // The athlete's preferred cycle fills the end of the plan; any odd-sized blocks go first.
  function layout(n, cycle) {
    const total = n + 1, other = cycle === 4 ? 3 : 4; let odd = 0;
    while (odd * other <= total && (total - odd * other) % cycle) odd++;
    let sizes = odd * other <= total ? [...Array(odd).fill(other), ...Array((total - odd * other) / cycle).fill(cycle)] : null;
    if (!sizes) sizes = total === 5 ? [2, 3] : [total]; // too short for full blocks
    const out = []; sizes.forEach((z, k) => { for (let q = 0; q < z - 1; q++) out.push('load'); if (k < sizes.length - 1) out.push('recovery'); });
    return out;
  }

  // ---- Athlete scores ----
  function scoreOne(sport, value, age, sex, R) {
    if (!(value > 0)) return null;
    const C = R.scoring, key = { run: 'run5kSec', bike: 'bikeWkg', swim: 'swimCssSec' }[sport];
    const row = C[key].find(x => (age || 30) <= x[0]);
    const cut = sex === 'male' ? row[1] : sex === 'female' ? row[2] : [0, 1].map(i => (row[1][i] + row[2][i]) / 2);
    const perf = v => sport === 'bike' ? v : 1 / v; // pace becomes speed, so higher is always better
    const p = perf(value), b = perf(cut[0]), a = perf(cut[1]), lo = b * C.floorRatio, hi = a * C.eliteRatio[sport];
    const y = p < b ? 1 + 32 * (p - lo) / (b - lo) : p < a ? 33 + 34 * (p - b) / (a - b) : 67 + 32 * (p - a) / (hi - a);
    return Math.max(1, Math.min(99, Math.round(y)));
  }
  // Swim uses the 400 and 200 (critical swim speed), bike uses FTP per kg, run uses 5K time.
  function scoreAthlete(a, R) {
    const css = a.cssSecPer100 || (a.swim400Sec > a.swim200Sec && a.swim200Sec > 0 ? (a.swim400Sec - a.swim200Sec) / 2 : null);
    const scores = { swim: scoreOne('swim', css, a.age, a.sex, R), bike: scoreOne('bike', a.ftp && a.weightKg ? a.ftp / a.weightKg : null, a.age, a.sex, R), run: scoreOne('run', a.run5kSec, a.age, a.sex, R) };
    const w = R.scoring.overallWeights, known = SPORTS.filter(s => scores[s] != null);
    const overall = known.length ? Math.round(sum(known.map(s => scores[s] * w[s])) / sum(known.map(s => w[s]))) : null;
    const [x, y] = R.scoring.levelLines;
    return { scores, overall, level: overall == null ? 'intermediate' : overall < x ? 'beginner' : overall < y ? 'intermediate' : 'advanced', missing: SPORTS.filter(s => scores[s] == null) };
  }
  function weakSport(scores, R) {
    if (!scores || SPORTS.some(s => scores[s] == null)) return null; // needs all three
    const gaps = SPORTS.map(s => ({ sport: s, gap: sum(SPORTS.filter(o => o !== s).map(o => scores[o])) / 2 - scores[s] })).sort((a, b) => b.gap - a.gap);
    const g = gaps[0]; if (g.gap < R.weakSport.gap) return null;
    return { sport: g.sport, gap: Math.round(g.gap), steps: g.gap >= R.weakSport.bigGap ? 2 : 1 };
  }

  // Expected race bike split in minutes, and the longest ride it calls for.
  function rideTarget(input, R) {
    const B = R.rideFromBikeSplit, D = B[input.raceType]; if (!D) return null;
    // Tested numbers only: athletes tend to guess their race times wrong.
    const a0 = input.athlete || {}, tested = a0.ftp > 0 && a0.weightKg > 0;
    const x = tested ? scoreOne('bike', a0.ftp / a0.weightKg, 30, 'male', R) : B.scoreIfUnknown[input.level], T = B.mphByScore;
    const i = Math.max(1, T.findIndex(t => x <= t[0])), [a, u] = T[i - 1], [b, v] = T[i];
    const split = D.miles / ((u + (v - u) * (x - a) / (b - a)) * D.speedFactor) * 60;
    return { split: Math.round(split), basis: tested ? 'FTP per kg' : 'level, until the bike test', target: r5(Math.max(D.min, Math.min(D.max, split * D.ratio * B.goalFactor[input.goal]))) };
  }

  // ---- Trips, time off and secondary races ----
  // For each day of the plan: the strongest break on it, the sports available, and nearby B races.
  const LEVELS = { lighter: 1, rest: 2, off: 3 };
  function calendarOf(input, startMon, weeks, R) {
    const breaks = (input.breaks || []).filter(b => b && LEVELS[b.level] && b.start && b.end && b.end >= b.start);
    const races = (input.bRaces || []).filter(b => b && b.date && b.date !== input.raceDate).map(b => Object.assign({}, R.bRace[b.type] || R.bRace.default, b));
    const out = [];
    for (let w = 0; w < weeks; w++) {
      const days = WEEK.map((name, d) => {
        const t = startMon + (w * 7 + d) * DAY, date = iso(t), day = { name, date, level: 0, sports: null };
        breaks.forEach(b => { if (date < b.start || date > b.end) return; if (LEVELS[b.level] > day.level) { day.level = LEVELS[b.level]; day.label = b.name; } if (Array.isArray(b.sports)) day.sports = (day.sports || SPORTS).filter(s => b.sports.includes(s)); });
        races.forEach(r => { const gap = Math.round((t - ms(r.date)) / DAY); if (gap === 0) day.race = true; else if (gap < 0 && -gap <= r.before || gap > 0 && gap <= r.after) day.nearRace = true; });
        return day;
      });
      const tripDays = days.filter(d => d.level > 0).length;
      const raceWeek = races.some(r => r.fullWeek && days.some(d => d.date === iso(ms(r.date) - 3 * DAY)));
      out.push({ days, tripDays, offDays: days.filter(d => d.level === 3).length, forced: tripDays >= R.breaks.daysThatMakeARecoveryWeek || raceWeek });
    }
    return out;
  }
  // A forced easy week takes the place of a recovery week, and the rhythm restarts after it.
  function layoutAround(cal, cycle) {
    const out = []; let run = 0; const flush = () => { if (run) out.push(...layout(run, cycle)); run = 0; };
    cal.forEach(c => { if (c.forced) { flush(); out.push('recovery'); } else run++; }); flush();
    return out;
  }
  // Change the sessions on affected days. Only ever makes days easier.
  function applyCalendar(S, cal, kind, R) {
    const B = R.breaks;
    for (let i = S.length - 1; i >= 0; i--) {
      const s = S[i], d = cal.days.find(x => x.name === s.day); if (!d || s.sport === 'race') continue;
      if (d.level === 3 || d.race || d.sports && !d.sports.includes(s.sport)) { S.splice(i, 1); continue; }
      const easy = () => { s.hard = 0; delete s.test; if (s.type !== 'long' && s.type !== 'brick') s.type = 'easy'; };
      if (d.nearRace) { easy(); s.type = 'easy'; s.min = Math.max(20, Math.round(Math.min(s.min, 90) * 0.6)); }
      if (d.level === 2) { easy(); s.type = 'easy'; s.min = Math.max(15, Math.min(B.rest.maxSessionMin, Math.round(s.min * (kind === 'recovery' ? 1 : B.rest.volume)))); }
      if (d.level === 1 && kind !== 'recovery') { s.min = Math.max(15, Math.round(s.min * B.lighter.volume)); s.hard = Math.round(s.hard * B.lighter.hard); if (s.hard < 10 || s.test) easy(); }
      if (d.level) s.trip = d.label || 'Time off';
    }
  }
  // Each sport starts near what the athlete does now, then moves to what the race needs.
  function shareAt(w, last, input, race, R) {
    const target = R.sportShare[race], now = input.currentBySport, tot = now ? sum(SPORTS.map(s => now[s] || 0)) : 0;
    if (!(tot > 0)) return null;
    const t = Math.min(1, w / Math.max(R.sportStart.minBlendWeeks, last));
    return t >= 1 ? null : SPORTS.map((s, i) => (now[s] || 0) / tot * (1 - t) + target[i] * t);
  }

  // Sports whose number is missing, or older than the limit when the plan starts. An unknown date counts as recent.
  function testsDueEarly(input, R) {
    const a = input.athlete || {}, has = { swim: a.cssSecPer100, bike: a.ftp, run: a.run5kSec }, on = a.testedOn || {};
    return SPORTS.filter(s => !(has[s] > 0) || on[s] && ms(input.startDate) - ms(on[s]) > R.testing.oldAfterWeeks * 7 * DAY);
  }

  function generate(raw, R) {
    const input = Object.assign({}, raw), flags = [], trace = [];
    const scored = input.athlete ? scoreAthlete(input.athlete, R) : null;
    if (!input.level) input.level = scored ? scored.level : 'intermediate';
    if (!input.age && input.athlete) input.age = input.athlete.age;
    const { raceType: race, level, goal } = input;
    if (!R.planWeeks[race]) throw new Error('Unsupported race: ' + race);
    if (!R.peakHours[race][level] || !R.peakHours[race][level][goal]) throw new Error('Unknown level or goal');
    const lv = ['beginner', 'intermediate', 'advanced'].indexOf(level), SD = R.startDefaults, skipped = [];
    if (input.currentBySport) { const t = sum(SPORTS.map(s => input.currentBySport[s] || 0)); if (t > 0) input.currentWeeklyHours = t; else delete input.currentBySport; }
    if (!(input.currentWeeklyHours > 0)) { input.currentWeeklyHours = Math.max(SD.minHours, R.peakHours[race][level][goal] * SD.hoursShareOfPeak); skipped.push('weekly hours'); }
    if (!(input.recentLongRide > 0)) { input.recentLongRide = SD.longRide[race][lv]; skipped.push('long ride'); }
    if (!(input.recentLongRun > 0)) { input.recentLongRun = SD.longRun[race][lv]; skipped.push('long run'); }
    if (skipped.length) flags.push({ code: 'DEFAULT_START', msg: 'Standard starting point used for: ' + skipped.join(', ') });
    const ride = rideTarget(input, R);
    if (ride) trace.push(`TRI-LONG-002 expected bike split ${ride.split} min (${ride.basis}), longest ride target ${ride.target} min`);
    const weak = weakSport(scored && scored.scores, R);
    if (weak) trace.push(`TRI-WEAK-001 ${weak.sport} is ${weak.gap} points behind the other two`);
    const raceMon = monday(ms(input.raceDate)), startMon = monday(ms(input.startDate));
    const avail = Math.round((raceMon - startMon) / (7 * DAY)) + 1;
    if (avail < R.minWeeksToBuildPlan) throw new Error('Race is too close to build a plan (' + avail + ' weeks)');
    const want = R.planWeeks[race][level], weeks = Math.min(want, avail), maint = avail - weeks;
    trace.push(`TRI-LEN-001 ${race}/${level}: ${want}-week plan, ${maint} maintenance weeks first`);
    if (weeks < want) flags.push({ code: 'SHORT_NOTICE', msg: `${weeks} weeks available, ${want} recommended` });
    const taper = R.taperWeeks[race], nTrain = weeks - taper;
    const cycle = input.age >= R.recovery.olderAge ? R.recovery.olderCycleWeeks : R.recovery.cycleWeeks;
    const cal = calendarOf(input, startMon, avail, R), allKinds = layoutAround(cal.slice(0, maint + nTrain), cycle), maintKinds = allKinds.slice(0, maint), kinds = allKinds.slice(maint); // one rhythm across maintenance and plan
    const nLoad = kinds.filter(k => k === 'load').length;
    const peakLen = Math.min(R.peakPhaseWeeks[race], Math.max(1, Math.floor(nTrain / 2))), buildLen = nTrain - peakLen;

    // Volume: choose the peak, then work back to a start the athlete can actually handle.
    let peak = R.peakHours[race][level][goal];
    if (level === 'advanced' && goal === 'pr' && R.topEndPeak[race] && input.maxWeeklyHours >= R.topEndPeak[race]) peak = R.topEndPeak[race];
    const target = peak;
    if (input.maxWeeklyHours && input.maxWeeklyHours < peak) { peak = input.maxWeeklyHours; flags.push({ code: 'TIME_CAPPED', msg: `Peak ${target}h limited to ${peak}h available` }); }
    // Maintenance grows toward the start volume at most 5% per loading week.
    const maintHours = []; let m = Math.min(input.currentWeeklyHours, R.startShareOfPeak.max * peak);
    maintKinds.forEach((k, i) => {
      if (k === 'recovery') { maintHours.push(m * (1 - R.recovery.volumeCut)); return; }
      if (i) m = Math.min(m * 1.05, Math.max(m, R.startShareOfPeak.target * peak));
      maintHours.push(m);
    });
    const start = Math.min(Math.max(R.startShareOfPeak.target * peak, Math.min(m, R.startShareOfPeak.max * peak)), m * R.maxStartOverCurrent);
    const steps = Math.max(1, nLoad - 2); // peak is reached on the second-to-last load week and held
    const reach = Math.min(start * Math.pow(R.maxLoadWeekGrowth, steps), m * R.maxPeakOverCurrent);
    if (reach < peak - 0.05) { flags.push({ code: 'PEAK_REDUCED', msg: `From ${input.currentWeeklyHours}h/week, a safe ramp reaches ${reach.toFixed(1)}h, not ${peak}h` }); peak = reach; }
    const g = Math.pow(peak / start, 1 / steps);
    trace.push(`TRI-VOL-001 peak ${peak.toFixed(1)}h, start ${start.toFixed(1)}h, +${((g - 1) * 100).toFixed(1)}% per load week`);

    const topRung = Math.min(R.peakRung[level][goal], R.rungCapByRace[race]);
    const T = trainingDays(input, R.trainingDays.default[level][goal] === 7, R.trainingDays.easyDayMaxMin), plan = []; let li = 0, offRun = 0, actual = 0, last = m; const testedWeek = {}, due = testsDueEarly(input, R), best = { bike: input.recentLongRide, run: input.recentLongRun }, G = R.longGrowth;
    for (let w = 0; w < avail; w++) {
      const t = startMon + w * 7 * DAY, p = w - maint; let phase, stage, kind, hours, rung;
      if (p < 0) { phase = stage = 'maintenance'; kind = maintKinds[w]; hours = maintHours[w]; rung = Math.max(1, topRung - 2); }
      else if (p < nTrain) {
        kind = kinds[p]; phase = p < buildLen ? 'build' : 'peak';
        stage = phase === 'peak' ? 'peak' : p < buildLen / 2 ? 'buildEarly' : 'buildLate';
        rung = Math.max(1, topRung - { buildEarly: 2, buildLate: 1, peak: 0 }[stage]);
        if (kind === 'load') { last = hours = start * Math.pow(g, Math.min(li, steps)); li++; } else hours = last * (1 - R.recovery.volumeCut);
      } else { phase = stage = 'taper'; kind = 'taper'; hours = peak * R.taperVolume[taper][p - nTrain]; rung = Math.max(1, topRung - 2); }
      while (rung > 1 && hours * 60 / sum(R.rungs[rung - 1]) < R.minAverageSessionMin) rung--; // too little time for this many sessions
      const daysToRace = (ms(input.raceDate) - t) / DAY - 6;
      const calm = !cal[w].tripDays && !cal[w].days.some(d => d.race || d.nearRace); // never test on a trip or next to a race
      // Recovery weeks test every sport that's due. Before the first one, only a missing or old number is tested, and never in week 1.
      const test = calm && daysToRace > R.testing.noTestDaysBeforeRace ? SPORTS.filter(s => testedWeek[s] == null
        ? (kind === 'recovery' || due.includes(s)) && w + 1 >= R.testing.missingNumberWeek
        : kind === 'recovery' && w - testedWeek[s] >= R.testing.minWeeksBetween) : [];
      // Recovery, taper and growth all work from what the last loading week really was, not what was targeted.
      if (kind === 'load' && actual) hours = Math.min(hours, actual * R.maxLoadWeekGrowth);
      if (kind === 'recovery' && actual) hours = actual * (1 - R.recovery.volumeCut);
      if (kind === 'taper' && actual) hours = Math.min(peak, actual) * R.taperVolume[taper][p - nTrain];
      const longMax = { bike: Math.max(best.bike * (1 + G.pct), best.bike + G.minRide), run: Math.max(best.run * (1 + G.pct), best.run + G.minRun) };
      const wk = week({ share: shareAt(w, maint + Math.ceil(buildLen / 2), input, race, R), cal: cal[w], T: kind === 'load' ? T : T.withRest, rideCap: ride && ride.target, longMax, weak: R.weakSport.stages.includes(stage) ? weak : null, w, start: iso(t), phase, stage, kind, hours, rung, test, race, level, raceDow: (new Date(ms(input.raceDate)).getUTCDay() + 6) % 7, raceWeek: w === avail - 1 }, R);
      plan.push(wk);
      wk.sessions.forEach(s => { if (s.test) testedWeek[s.sport] = w; }); // a test that didn't fit waits for the next recovery week
      if (kind === 'load') { actual = wk.builtMin / 60; best.bike = Math.max(best.bike, wk.longRide); best.run = Math.max(best.run, wk.longRun); }
      // After real time off, come back below where you left.
      offRun = cal[w].offDays ? offRun + cal[w].offDays : 0;
      const back = R.breaks.comeback.filter(x => offRun >= x[0]).pop(), next = cal[w + 1];
      if (back && !(next && next.offDays)) { const f = back[1]; if (actual) actual *= f; best.bike *= f; best.run *= f; offRun = 0; }
    }
    if (plan.some(k => (k.notes || []).includes('HARD_DAY_DROPPED'))) flags.push({ code: 'HARD_DAY_DROPPED', msg: 'Your training days are too close together for every hard session, so some were made easy.' });
    if (plan.some(k => (k.notes || []).includes('SESSION_DROPPED'))) flags.push({ code: 'SESSION_DROPPED', msg: 'There are more sessions than your training days can hold, so some easy ones were left out.' });
    (input.breaks || []).forEach(b => {
      const hit = plan.filter(k => k.start <= b.end && iso(ms(k.start) + 6 * DAY) >= b.start), n = b.name || 'Your time off';
      if (b.level !== 'lighter' && hit.some(k => k.phase === 'peak')) flags.push({ code: 'BREAK_IN_PEAK', msg: `${n} falls in your peak weeks, when training matters most. Move it earlier if you can.` });
      if ((ms(b.end) - ms(b.start)) / DAY >= 13 && b.level === 'off') flags.push({ code: 'LONG_BREAK', msg: `${n} is two weeks or more with no training, so the plan rebuilds gradually afterwards.` });
    });
    const topRide = Math.max(...plan.map(k => k.longRide));
    if (ride && topRide < ride.split * R.rideFromBikeSplit.warnBelow) flags.push({ code: 'LONG_RIDE_SHORT', msg: `Longest ride ${topRide} min is well under the expected ${ride.split} min bike split. More weekly hours would help.` });
    return { ride, rulesVersion: R.version, input, athlete: scored, weakSport: weak, planWeeks: weeks, maintenanceWeeks: maint, targetPeakHours: target, peakHours: +peak.toFixed(1), flags, trace, weeks: plan };
  }

  const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  // The athlete's training days, always including the long days. Seven days is only for athletes whose
  // default is 7, and then one of them is `easyDay`. `withRest` is the same week with that day off.
  function trainingDays(input, seven, easyMax) {
    const longRide = WEEK.includes(input.longRideDay) ? input.longRideDay : 'Sat';
    const longRun = WEEK.includes(input.longRunDay) && input.longRunDay !== longRide ? input.longRunDay : longRide === 'Sun' ? 'Sat' : 'Sun';
    const picked = Array.isArray(input.days) && input.days.length ? input.days : seven ? WEEK : WEEK.slice(1);
    let days = WEEK.filter(d => picked.includes(d) || d === longRide || d === longRun);
    if (days.length < 7) { const T = { days, longRide, longRun }; T.withRest = T; return T; }
    const easyDay = ['Mon', 'Fri', 'Thu'].find(d => d !== longRide && d !== longRun), withRest = { days: days.filter(d => d !== easyDay), longRide, longRun };
    return seven ? { days, longRide, longRun, easyDay, easyMax, withRest } : Object.assign(withRest, { withRest });
  }

  // Put sessions on days. Never a hard ride and hard run on the same or neighbouring days.
  // Everything else is a preference: spread each sport out, spread the work out, protect long days.
  function place(S, T) {
    const at = (s, d) => { s.day = d; }, idx = d => WEEK.indexOf(d), on = d => S.filter(s => s.day === d);
    const near = (a, b) => { const g = Math.abs(idx(a) - idx(b)); return Math.min(g, 7 - g); };
    const notes = []; S.forEach(s => { s.day = null; });
    S.forEach(s => { if (s.type === 'long') at(s, s.sport === 'bike' ? T.longRide : T.longRun); if (s.type === 'brick') at(s, T.longRide); });
    const isHard = s => s.sport !== 'swim' && s.hard > 0, longs = [T.longRide, T.longRun];
    const q = S.filter(s => s.sport !== 'swim' && (s.type === 'quality' || s.type === 'test'));
    // Try every pair of days for the hard ride and hard run and keep the best.
    let best = null;
    const fixedHard = S.filter(s => s.day && isHard(s)).map(s => s.day);
    const cost = days => { let c = 0; days.forEach((d, k) => {
      if (longs.includes(d)) c += 40;
      if (q[k].sport === 'run' && near(d, T.longRun) === 1) c += 6;
      if (q[k].sport === 'bike' && near(d, T.longRide) === 1) c += 6;
      if (near(d, T.longRide) === 1) c += 2; if (near(d, T.longRun) === 1) c += 2;
      if (idx(d) === 0) c += 1;
    }); return c; };
    const longOf = { bike: T.longRide, run: T.longRun };
    const legal = days => { if (days.some((d, k) => d === longOf[q[k].sport])) return false; const h = fixedHard.concat(days.filter((d, k) => q[k].hard > 0 || q[k].type === 'test')); return h.every((a, x) => h.every((b, y) => x === y || near(a, b) > 1)); };
    const work = T.days.filter(d => d !== T.easyDay), pairs = q.length === 2 ? work.flatMap(a => work.map(b => [a, b])) : q.length === 1 ? work.map(a => [a]) : [[]];
    pairs.forEach(d => { if (!legal(d)) return; const c = cost(d); if (!best || c < best.c) best = { c, d }; });
    if (best) q.forEach((s, k) => at(s, best.d[k]));
    else { // Not enough spread-out days: keep the hard ride, make the run easy.
      notes.push('HARD_DAY_DROPPED');
      const run = q.find(s => s.sport === 'run'), ride = q.find(s => s.sport === 'bike');
      if (run) { run.hard = 0; run.type = 'easy'; delete run.test; }
      if (ride) { const ok = work.filter(d => d !== T.longRide && fixedHard.every(h => near(h, d) > 1)); if (ok.length) at(ride, ok.sort((a, b) => longs.includes(a) - longs.includes(b))[0]); else { ride.hard = 0; ride.type = 'easy'; delete ride.test; } }
    }
    const order = { css: 0, test: 0, easy: 1 };
    S.filter(s => !s.day).sort((a, b) => (order[a.type] - order[b.type]) || (a.sport === 'swim' ? 0 : 1) - (b.sport === 'swim' ? 0 : 1) || b.min - a.min).forEach(s => {
      let pick = null;
      T.days.forEach(d => {
        const here = on(d), main = here.filter(x => x.type !== 'brick');
        if (d === T.easyDay && (here.length || s.sport === 'run' || s.hard || s.test || s.type !== 'easy' || s.min > T.easyMax)) return;
        let c = main.length >= 3 ? 200 : main.length >= 2 ? 60 : main.length * 5;
        if (here.some(x => x.sport === s.sport)) c += 200;
        c += T.days.filter(o => near(o, d) === 1 && on(o).some(x => x.sport === s.sport)).length * 4;
        c += sum(here.map(x => x.min)) / 45; if (longs.includes(d)) c += 3;
        if (!pick || c < pick.c) pick = { c, d };
      });
      if (pick.c >= 200) { s.drop = true; notes.push('SESSION_DROPPED'); } else at(s, pick.d);
    });
    for (let k = S.length - 1; k >= 0; k--) if (S[k].drop) S.splice(k, 1);
    S.sort((a, b) => idx(a.day) - idx(b.day));
    return notes;
  }

  // The swim test needs an easy day between it and the other tests, and stays off the long days.
  // If no swim fits, it waits for the next recovery week.
  function placeSwimTest(S, T, R) {
    const gap = (a, b) => { const g = Math.abs(WEEK.indexOf(a) - WEEK.indexOf(b)); return Math.min(g, 7 - g); };
    const others = S.filter(s => s.test).map(s => s.day), swims = S.filter(s => s.sport === 'swim');
    const fits = d => d !== T.longRide && d !== T.longRun && d !== T.easyDay && others.every(o => gap(o, d) >= R.testing.minDaysApart);
    let f = swims.find(s => fits(s.day));
    if (!f) {
      const day = T.days.find(d => fits(d) && !swims.some(s => s.day === d) && S.filter(s => s.day === d).length < 2);
      if (day) { f = swims[swims.length - 1]; f.day = day; S.sort((a, b) => WEEK.indexOf(a.day) - WEEK.indexOf(b.day)); }
    }
    if (f) { f.type = 'test'; f.test = 'CSS'; }
  }

  // Weak swim: more swims. Weak bike: one more ride. Weak run: more run time but no extra run (injury risk).
  function helpWeak(k, share, counts, R, total, stage) {
    // Full help in build, one step at most in peak so race-specific long sessions stay intact.
    const W = R.weakSport, i = SPORTS.indexOf(k.sport), steps = stage === 'peak' ? 1 : k.steps, move = W.shareShift * (k.sport === 'run' ? 1 : steps);
    // Only add sessions while the week still has room for proper ones.
    const room = () => total / (sum(counts) + 1) >= R.minEasySessionMin * 1.75;
    if (k.sport === 'swim') for (let q = 0; q < steps && counts[0] < W.maxSwims && room(); q++) counts[0]++;
    if (k.sport === 'bike' && counts[1] < W.maxRides && room()) counts[1]++;
    // The time comes evenly from the other two sports, and the bike never drops below its floor.
    [0, 1, 2].filter(o => o !== i).forEach(o => { const amt = Math.max(0, o === 1 ? Math.min(move / 2, share[1] - W.minBikeShare) : move / 2); share[i] += amt; share[o] -= amt; });
  }

  // While sports are still uneven: keep every session worth doing, and split a big run load over more runs.
  function balance(share, counts, total, R) {
    const Q = R.sportStart, floor = SPORTS.map((s, i) => Math.min(R.sportShare.ironman[i] * 1.6, counts[i] * Q.minSessionMin[s] / total));
    for (let pass = 0; pass < 3; pass++) {
      const need = share.map((v, i) => Math.max(0, floor[i] - v)), short = sum(need); if (short < 1e-6) break;
      const spare = share.map((v, i) => Math.max(0, v - floor[i])), have = sum(spare); if (have <= 0) break;
      share.forEach((v, i) => { share[i] = need[i] ? floor[i] : v - spare[i] / have * Math.min(short, have); });
    }
    while (counts[2] < Q.maxRuns && share[2] * total / counts[2] > Q.splitRunsOver) counts[2]++;
  }

  function week(c, R) {
    if (c.raceWeek) return raceWeek(c, R);
    const I = R.intensity, total = c.hours * 60, share = (c.share || R.sportShare[c.race]).slice(), counts = R.rungs[c.rung - 1].slice();
    if (c.weak) helpWeak(c.weak, share, counts, R, total, c.stage);
    if (c.share) balance(share, counts, total, R);
    const mins = share.map(s => total * s), S = [];
    const hardShare = c.kind === 'recovery' ? R.recovery.hardShare : 1 - I.lowTarget;
    // Hard minutes per sport: at the target, limited by what fits in the quality sessions.
    const longRide3 = I.maxHardDays[c.stage] >= 3 && c.kind === 'load';
    SPORTS.forEach((sp, i) => {
      const n = counts[i]; let tot = mins[i], hard = tot * hardShare;
      // Brick run-off: extra session, not counted in the rung, but its minutes count as run volume.
      if (sp === 'run' && c.kind === 'load' && R.brickRun[c.stage]) {
        const b = Math.min(R.brickRun[c.stage][c.race], tot * 0.12); tot -= b;
        S.push({ sport: 'run', type: 'brick', min: b, hard: 0 });
      }
      let long = 0; const easyMin = Math.min(R.minEasySessionMin, tot / n * 0.6);
      if (sp !== 'swim') {
        const viaSplit = sp === 'bike' && c.rideCap;
        const cap = viaSplit ? c.rideCap : R.longSession[sp + 'Cap'][c.race][c.level];
        const shareCap = viaSplit && c.stage === 'peak' ? R.rideFromBikeSplit.peakShare[n] : sp === 'run' && c.stage === 'peak' && c.race === 'ironman' ? R.longSession.runSharePeak[n] : R.longSession[sp + 'Share'][n];
        long = Math.min(cap, tot * shareCap, c.longMax[sp]);
      }
      // If recent long sessions are short, the whole sport starts smaller instead of piling time into other days.
      if (sp !== 'swim' && tot > long * (1 + (n - 1) * 0.9)) { hard *= long * (1 + (n - 1) * 0.9) / tot; tot = long * (1 + (n - 1) * 0.9); }
      // Never let the long session squeeze out the quality work that keeps the sport inside its 75-85% band.
      if (sp !== 'swim' && c.kind === 'load') long = Math.min(long, tot - easyMin * (n - 2) - tot * 0.18 / 0.6);
      const rest = tot - long, slots = sp === 'swim' ? n : n - 1;
      if (sp === 'swim') {
        for (let k = 0; k < n; k++) S.push({ sport: sp, type: k < Math.min(2, n) && hard > 0 ? 'css' : 'easy', min: tot / n, hard: k < 2 ? hard / 2 : 0 });
      } else {
        // The quality session is longer than an even share so its hard minutes stay within 60% of it.
        const q = slots === 1 ? rest : Math.min(rest * 0.7, long, Math.max(rest / slots, rest - easyMin * (slots - 1)), Math.max(rest / slots * 1.5, Math.min(hard, 75) / 0.6, 40));
        const qHard = Math.min(hard, q * 0.6, sp === 'bike' ? 75 : 60);
        const spill = sp === 'bike' && longRide3 ? Math.min(hard - qHard, long * 0.3) : 0;
        S.push({ sport: sp, type: 'long', min: long, hard: spill });
        S.push({ sport: sp, type: 'quality', min: q, hard: qHard });
        for (let k = 1; k < slots; k++) S.push({ sport: sp, type: 'easy', min: (rest - q) / (slots - 1), hard: 0 });
      }
    });
    const testing = c.test || [];
    S.forEach(s => { if (s.type === 'quality' && testing.includes(s.sport)) { s.type = 'test'; s.test = s.sport === 'bike' ? 'FTP' : 'run threshold'; } });
    const notes = place(S, c.T);
    if (testing.includes('swim')) placeSwimTest(S, c.T, R);
    const modShare = I.moderateShareOfHard[c.race][c.stage];
    S.forEach(s => { s.min = Math.max(5, Math.round(s.min)); s.hard = Math.round(s.hard); });
    const builtMin = sum(S.map(s => s.min)); // what the week was before trips changed it
    if (c.cal) applyCalendar(S, c.cal, c.kind, R);
    const by = sp => S.filter(s => s.sport === sp), low = a => { const t = sum(a.map(s => s.min)); return t ? 1 - sum(a.map(s => s.hard)) / t : 1; };
    const hardMin = sum(S.map(s => s.hard)), longest = sp => Math.max(0, ...by(sp).filter(s => s.type === 'long').map(s => s.min));
    return { week: c.w + 1, start: c.start, phase: c.phase, stage: c.stage, kind: c.kind, raceWeek: c.raceWeek, hours: +(sum(S.map(s => s.min)) / 60).toFixed(1), builtMin,
      trip: c.cal && (c.cal.days.find(d => d.level) || {}).label, tripDays: c.cal ? c.cal.tripDays : 0, bRace: !!(c.cal && c.cal.days.some(d => d.race)), noStrength: c.cal ? c.cal.days.filter(d => d.level >= 2 || d.race || d.nearRace).map(d => d.name) : [],
      counts: { swim: counts[0], bike: counts[1], run: counts[2] }, strength: R.strengthPerWeek[c.stage], test: S.some(s => s.type === 'test'),
      low: { total: low(S), swim: low(by('swim')), bike: low(by('bike')), run: low(by('run')) },
      hardMinutes: hardMin, moderateMinutes: Math.round(hardMin * modShare), highMinutes: hardMin - Math.round(hardMin * modShare),
      longRide: longest('bike'), longRun: longest('run'), notes, sessions: S };
  }

  // Race week: short, sharp, nothing long. Counted back from race day.
  function raceWeek(c, R) {
    const D = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], k = Math.min(R.raceWeekScale[c.race], c.hours * 60 / 140);
    const S = [[5, 'bike', 'openers', 50, 8], [4, 'swim', 'openers', 30, 5], [3, 'run', 'openers', 30, 5], [1, 'bike', 'shakeout', 20, 2], [1, 'run', 'shakeout', 10, 1]]
      .filter(x => c.raceDow - x[0] >= 0 && (x[0] === 1 || c.T.days.includes(D[c.raceDow - x[0]]))).map(x => ({ day: D[c.raceDow - x[0]], sport: x[1], type: x[2], min: r5(x[3] * k), hard: x[4] }));
    const min = sum(S.map(s => s.min)), hard = sum(S.map(s => s.hard)), n = sp => S.filter(s => s.sport === sp).length;
    const lo = sp => { const a = S.filter(s => s.sport === sp); return a.length ? 1 - sum(a.map(s => s.hard)) / sum(a.map(s => s.min)) : 1; };
    if (c.cal) applyCalendar(S, c.cal, 'taper', R);
    S.push({ day: D[c.raceDow], sport: 'race', type: 'race', min: 0, hard: 0 });
    const mod = Math.round(hard * R.intensity.moderateShareOfHard[c.race].taper);
    return { week: c.w + 1, start: c.start, phase: 'taper', stage: 'taper', kind: 'taper', raceWeek: true, builtMin: min, noStrength: [], tripDays: 0, hours: +(min / 60).toFixed(1), counts: { swim: n('swim'), bike: n('bike'), run: n('run') },
      strength: 0, test: false, low: { total: min ? 1 - hard / min : 1, swim: lo('swim'), bike: lo('bike'), run: lo('run') }, hardMinutes: hard, moderateMinutes: mod, highMinutes: hard - mod, longRide: 0, longRun: 0, sessions: S };
  }

  // Midweek check: what is left of this week's hard budget? Only ever removes intensity.
  function midweek(wk, done, today) {
    const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], i = order.indexOf(today);
    const used = sum(done.map(d => d.hard)); let left = Math.max(0, wk.hardMinutes - used); const changes = [];
    const sessions = wk.sessions.filter(s => order.indexOf(s.day) >= i).map(s => ({ ...s })).sort((a, b) => order.indexOf(a.day) - order.indexOf(b.day));
    sessions.forEach(s => {
      if (!s.hard) return;
      const allow = Math.min(s.hard, left); left -= allow;
      if (allow >= s.hard) return;
      const to = allow >= 10 ? allow : 0; // under 10 min is not worth a hard session
      changes.push({ day: s.day, sport: s.sport, from: s.hard, to }); s.hard = to; if (!to) s.type = s.type === 'long' ? 'long' : 'easy';
    });
    return { budget: wk.hardMinutes, used, sessions, changes };
  }

  // ---- Zones ----
  // Run threshold pace in seconds per mile, from a threshold test or a 5K.
  const thresholdPace = (a, R) => a.thresholdSecPerMile || (a.run5kSec ? a.run5kSec / 3.10686 * R.zones.thresholdPaceOver5k : null);
  // The athlete's six zones per sport, in watts, seconds per mile or seconds per 100. lo/hi are null at the open ends.
  // Pace zones run fastest to slowest the other way round, so for pace lo is the slower edge.
  function zones(a, R) {
    const Z = R.zones, band = (anchor, b, round) => [null].concat(b).map((x, i, all) => ({ zone: i + 1, name: Z.names[i],
      lo: x == null ? null : round(anchor * x), hi: i + 1 < all.length ? round(anchor * all[i + 1]) : null }));
    const out = {}, thr = thresholdPace(a, R), r = Math.round;
    if (a.ftp) out.bike = band(a.ftp, Z.bikePctFtp, r).map((z, i) => Object.assign(z, { lo: z.lo == null ? null : z.lo + (i > 0 ? 1 : 0) }));
    if (thr) out.run = band(thr, Z.runPctThresholdPace, r);
    if (a.cssSecPer100) out.swim = band(a.cssSecPer100, Z.swimPctCssPace, r);
    ['run', 'bike'].forEach(s => { const l = a.lthr && a.lthr[s]; if (l) out[s + 'Hr'] = band(l, Z.hrPctLthr[s], r).slice(0, 5); });
    return out;
  }
  // Race-day targets for this race and level.
  function raceTargets(raceType, level, a, R) {
    const T = R.raceTargets, z = zones(a, R), pct = T.bikePctFtp[raceType] && T.bikePctFtp[raceType][level];
    if (!pct) return null;
    const out = { bike: { pctFtp: pct, watts: a.ftp ? pct.map(x => Math.round(a.ftp * x)) : null } };
    ['run', 'swim'].forEach(s => { const zr = T[s + 'Zones'][raceType][level], band = z[s];
      out[s] = { zones: zr, range: band ? [band[zr[1] - 1].hi, band[zr[0] - 1].lo] : null }; }); // fast edge, slow edge
    return out;
  }
  // Which side of the easy line was it? Uses the best metric the athlete has. The line is the top of Z2.
  function lowCeiling(sport, a, R) {
    const Z = R.lowCeiling, top = R.zones;
    for (const m of Z.metricOrder[sport]) {
      if (sport === 'swim' && a.cssSecPer100) return { metric: 'pace', secPer100: Math.round(a.cssSecPer100 * top.swimPctCssPace[1]) };
      if (sport === 'bike' && m === 'power' && a.ftp) return { metric: 'power', watts: Math.round(a.ftp * top.bikePctFtp[1]) };
      if (sport === 'run' && m === 'pace' && thresholdPace(a, R)) return { metric: 'pace', secPerMile: Math.round(thresholdPace(a, R) * top.runPctThresholdPace[1]) };
      if (m === 'hr') { const l = a.lthr && a.lthr[sport]; if (l) return { metric: 'hr', bpm: Math.round(l * top.hrPctLthr[sport][1]), basis: 'LTHR' }; if (a.maxHr) return { metric: 'hr', bpm: Math.round(a.maxHr * Z.hrPctMax), basis: 'max HR' }; }
    }
    return { metric: 'rpe', max: 4 };
  }
  const api = { generate, trainingDays, rideTarget, scoreAthlete, weakSport, midweek, lowCeiling, zones, raceTargets, layout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TriathlonEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
