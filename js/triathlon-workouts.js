// Picks and builds the named workouts in triathlon plans. Run only for now; bike and swim follow the same shape.
// Every number comes from triathlon-rules.json ("runWorkouts"). Pure functions: no storage, clock or network.
//
// A workout is its zone, rep length and recovery. Those never change. Only the count does (reps, rounds or longest rung).
(function (root) {
  'use strict';
  const sum = a => a.reduce((x, y) => x + y, 0);
  const TEXT = {
    warm: 'Easy running, building gradually', strides: 'Strides: quick and relaxed, walk or jog between', cool: 'Easy jog, then walk', easy: 'Easy, conversational pace',
    3: 'Steady: comfortably hard', 4: 'Threshold: hard but repeatable', 5: 'Hard: very hard, hold your form', hill: 'Uphill at a very hard effort. Jog back down to recover. Go by feel, not pace.',
  };

  // The main set for one count: steps, hard minutes per zone, and total minutes including recoveries.
  function mainSet(w, n) {
    const main = (duration, zone, extra) => Object.assign({ type: 'main', duration, zone, label: w.byFeel ? TEXT.hill : TEXT[zone] }, w.byFeel ? { byFeel: true, target: 'by feel' } : {}, extra);
    const jog = min => ({ type: 'main', duration: min, zone: 1, label: 'Easy jog', recovery: true });
    let steps = [], set = '';
    if (w.shape === 'repeats') { steps = [main(w.rep, w.zone, { reps: n, rest: w.rest })]; set = `${n} x ${w.rep} min`; }
    else if (w.shape === 'block') { steps = [main(w.rep * n, w.zone)]; set = `last ${w.rep * n} min`; }
    else if (w.shape === 'ladder') {
      const rungs = Array.from({ length: n }, (_, i) => n - i);
      rungs.forEach((r, i) => { steps.push(main(r, r <= w.fastAtOrBelow ? w.fastZone : w.zone)); if (i < n - 1) steps.push(jog(r <= w.fastAtOrBelow ? w.shortRest : w.rest)); });
      set = rungs.join('-') + ' min';
    } else { // rounds
      for (let i = 0; i < n; i++) { w.pieces.forEach(p => steps.push(main(p[0], p[1]))); if (i < n - 1) steps.push(jog(w.rest)); }
      set = `${n} x (${w.pieces.map(p => p[0]).join('-')} min)`;
    }
    const zones = {}; steps.filter(s => s.zone >= 3).forEach(s => { zones[s.zone] = (zones[s.zone] || 0) + s.duration * (s.reps || 1); });
    return { steps, set, zones, hard: sum(Object.values(zones)), total: sum(steps.map(s => s.duration * (s.reps || 1) + (s.rest || 0) * ((s.reps || 1) - 1))) };
  }
  // Warm-up and cool-down. They are never squeezed to make room for hard work.
  function frame(w, set, min, W) {
    const S = W.shortSession, top = Math.max(...Object.keys(set.zones).map(Number));
    if (w.shape === 'block') return { warm: 0, strides: 0, cool: W.cooldown[3] };
    // Mostly-Z4 and mostly-Z3 workouts with a touch of Z5 still finish fast, so the fastest zone decides.
    return min < S.under ? { warm: S.warmup, strides: top > 3 ? S.strides : 0, cool: S.cooldown } : { warm: W.warmup[top].min, strides: W.warmup[top].strides, cool: W.cooldown[top] };
  }
  const minEasyBefore = 15; // a Fast Finish needs a real easy run first

  // Largest count that respects the week's hard minutes, the zone limits, the time available and gradual progress.
  function fit(id, s, level, ceiling, R) {
    const W = R.runWorkouts, w = W.list[id], caps = W.maxZoneMinutes[level];
    for (let n = Math.min(w.count[1], ceiling); n >= w.count[0]; n--) {
      const set = mainSet(w, n), f = frame(w, set, s.min, W);
      if (set.hard > s.hard || Object.keys(set.zones).some(z => set.zones[z] > caps[z]) || set.hard > caps[3]) continue;
      const spare = s.min - f.warm - f.cool - set.total;
      if (spare < (w.shape === 'block' ? minEasyBefore : 0)) continue;
      return { id, n, set, f, spare };
    }
    return null;
  }

  // Turn a choice into full steps that add up to the session time.
  function build(c, s, level, R) {
    const W = R.runWorkouts, w = W.list[c.id], F = W.filler, caps = W.maxZoneMinutes[level], st = W.stride;
    let spare = c.spare, blocks = 0, each = 0, hard = c.set.hard;
    if (w.shape !== 'block') { // leftover hard time becomes one or two steady pieces
      const room = Math.min(s.hard - hard, caps[3] - hard, caps[3] - (c.set.zones[3] || 0)), one = Math.min(F.rep, room, spare - F.gap);
      const two = Math.min(F.rep, Math.floor(room / 2), Math.floor((spare - F.gap - F.rest) / 2));
      if (F.maxBlocks > 1 && two >= F.shortest && two * 2 > one) { blocks = 2; each = two; } else if (one >= F.shortest) { blocks = 1; each = one; }
      if (blocks) { hard += blocks * each; spare -= F.gap + blocks * each + (blocks - 1) * F.rest; }
    }
    const steps = [], easy = spare >= 3 || w.shape === 'block' ? spare : 0, cool = c.f.cool + (easy ? 0 : spare);
    if (c.f.warm) steps.push({ type: 'warmup', duration: c.f.warm - c.f.strides, zone: 1, label: TEXT.warm });
    if (c.f.strides) steps.push({ type: 'warmup', reps: c.f.strides, duration: st.seconds / 60, rest: st.rest / 60, zone: 6, label: TEXT.strides });
    if (w.shape === 'block') steps.push({ type: 'warmup', duration: 5, zone: 1, label: TEXT.warm }, { type: 'main', duration: easy - 5, zone: 2, label: TEXT.easy });
    steps.push(...c.set.steps);
    if (blocks) steps.push({ type: 'main', duration: F.gap, zone: 1, label: 'Easy jog', recovery: true }, Object.assign({ type: 'main', duration: each, zone: F.zone, label: TEXT[F.zone] }, blocks > 1 ? { reps: blocks, rest: F.rest } : {}));
    if (easy && w.shape !== 'block') steps.push({ type: 'main', duration: easy, zone: 2, label: TEXT.easy });
    steps.push({ type: 'cooldown', duration: cool, zone: 1, label: TEXT.cool });
    return { id: c.id, count: c.n, set: c.set.set, name: `${w.name}: ${c.set.set}`, hard, filler: blocks * each, steps, load: w.zone === 3 && c.id !== 'gears' ? 'moderate' : 'hard' };
  }

  // Choose the run workout for every week. Returns new weeks; the plan passed in is not changed.
  function planRuns(plan, R) {
    const W = R.runWorkouts, level = plan.input.level, race = plan.input.raceType, last = {}, turn = {};
    const weeks = plan.weeks.map(k => {
      const wk = Object.assign({}, k, { moderateShare: k.hardMinutes ? k.moderateMinutes / k.hardMinutes : 1, sessions: k.sessions.map(s => Object.assign({}, s)) });
      const s = wk.sessions.find(x => x.sport === 'run' && x.type === 'quality' && x.hard > 0);
      if (s && !k.raceWeek) {
        const load = k.kind === 'load', rot = W.rotation[k.stage], list = rot[race] || rot.default;
        const start = id => W.list[id].count[0] + W.firstCountAboveMin[level];
        // Loading weeks may add one to the last count. Every other week stays below it.
        const ceiling = id => last[id] == null ? start(id) : load ? last[id] + 1 : last[id] - 1;
        const at = load ? turn[k.stage] || 0 : 0, order = load || k.stage === 'taper' ? list.map((_, i) => list[(at + i) % list.length]) : [];
        let c = null; for (const id of order.concat(W.fallback)) if ((c = fit(id, s, level, id === W.fallback ? W.list[id].count[1] : ceiling(id), R))) break;
        const was = s.hard;
        if (c) { s.workout = build(c, s, level, R); s.hard = s.workout.hard; } else { s.hard = 0; s.type = 'easy'; }
        if (load) { turn[k.stage] = at + 1; if (c && !s.trip) last[c.id] = Math.max(last[c.id] || 0, c.n); }
        recount(wk, was - s.hard);
      }
      // One easy run a week ends with strides. They are too short to count as hard.
      const E = W.stridesOnEasyRun, e = k.kind === 'load' && !k.bRace && wk.sessions.find(x => x.sport === 'run' && x.type === 'easy' && !x.trip && x.min >= E.minRun);
      if (e) e.strides = E[level];
      return wk;
    });
    return Object.assign({}, plan, { weeks });
  }
  // Keep the week's hard-minute totals true after a workout used less than its share.
  function recount(wk, freed) {
    if (!freed) return;
    wk.hardMinutes = Math.max(0, wk.hardMinutes - freed); wk.moderateMinutes = Math.round(wk.hardMinutes * wk.moderateShare); wk.highMinutes = wk.hardMinutes - wk.moderateMinutes;
    const low = a => { const t = sum(a.map(s => s.min)); return t ? 1 - sum(a.map(s => s.hard)) / t : 1; };
    wk.low = Object.assign({}, wk.low, { run: low(wk.sessions.filter(s => s.sport === 'run')), total: low(wk.sessions) });
  }

  // Easy runs, long runs and runs off the bike.
  function easyRun(s, R) {
    const st = R.runWorkouts.stride, easy = (d, extra) => Object.assign({ type: 'main', duration: d, zone: 2, label: TEXT.easy }, extra), cool = { type: 'cooldown', duration: 5, zone: 1, label: TEXT.cool };
    if (s.type === 'brick') return s.min < 15 ? [easy(s.min)] : [easy(s.min - 5), cool]; // the ride was the warm-up
    if (s.min < 20) return [easy(s.min)];
    const strides = s.strides || 0;
    return [{ type: 'warmup', duration: 5, zone: 1, label: TEXT.warm }, easy(s.min - 10 - strides)].concat(strides ? [{ type: 'main', reps: strides, duration: st.seconds / 60, rest: st.rest / 60, zone: 6, label: TEXT.strides }] : [], [cool]);
  }

  const api = { planRuns, mainSet, easyRun };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TriathlonWorkouts = api;
})(typeof window !== 'undefined' ? window : globalThis);
