// Training overview: the home button under the calendar, and the sheet it opens.
//   This week    what is planned and done so far, by sport
//   Full season  every week to race day, grouped by training phase. "All weeks" when there is no race plan.
// Read-only. All minutes come from getDayTotals in js/calendar.js, so they match the calendar cards.
(function (root) {
  'use strict';
  const GROUPS = [['swim', 'Swim', 'swim', 'swims'], ['bike', 'Bike', 'ride', 'rides'], ['run', 'Run', 'run', 'runs'], ['brick', 'Brick', 'session', 'sessions'], ['strength', 'Strength', 'session', 'sessions'], ['other', 'Other', 'session', 'sessions']];
  const ICON = { swim: 'swim', bike: 'bike', run: 'run', brick: 'zap', strength: 'weights', other: 'activity' };
  const MAX_WEEKS = 60, WEEKS_BACK = 4, MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ---- Dates: plain YYYY-MM-DD strings, so time zones and clock changes can't move a day ----
  const pad = n => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const monday = iso => addDays(iso, -((new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const weeksBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 604800000);
  const nice = iso => `${MON[+iso.slice(5, 7) - 1]} ${+iso.slice(8)}`;
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const sum = a => a.reduce((x, y) => x + y, 0);
  const time = min => { const t = Math.round(min), h = Math.floor(t / 60), m = t % 60; return !h ? `${m}m` : m ? `${h}h ${m}m` : `${h}h`; };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- Sessions ----
  function sportOf(e) {
    const s = String(e.discipline || e.type || '').toLowerCase();
    if (/^(swim|swimming)$/.test(s)) return 'swim';
    if (/^(bike|cycling)$/.test(s)) return 'bike';
    if (/^(run|running|long_run|tempo_threshold|track_workout|speed_work|hills|easy_recovery|endurance|fun_social)$/.test(s)) return 'run';
    if (s === 'brick') return 'brick';
    if (/^(strength|weightlifting|bodyweight|hyroxstrength)$/.test(s)) return 'strength';
    return 'other';
  }
  // Share of a workout spent above easy (zone 3 and up). Null when its steps carry no zones.
  function hardShare(e) {
    const edited = e.aiSession && e.aiSession.intervals, t = edited && edited.length ? { steps: edited } : root._baseWorkout(e, e.load, e.date, !!e.libraryWorkout), mins = v => root._intervalMin(v) || 0;
    let all = 0, hard = 0;
    for (const s of (t && t.steps) || []) {
      const z = s.zone != null ? s.zone : s.effort, zone = parseInt(String(z == null ? '' : z).replace(/\D*/, ''), 10), reps = s.reps || 1, work = mins(s.duration) * reps;
      if (!zone) return null;
      all += work + mins(s.restDuration || s.rest) * (reps - 1); if (zone >= 3) hard += work;
    }
    return all > 0 ? hard / all : null;
  }
  function readDay(date, now) {
    const planned = root.getDayTotals(date, true), actual = root.getDayTotals(date);
    const sessions = planned.items.filter(i => String(i.entry.discipline || i.entry.type) !== 'race').map((i, n) => {
      const e = i.entry, logged = i.kind === 'logged', extra = logged && (e.source === 'strava' || !!e.isCompletion);
      const done = date <= now && (extra || (logged && !!e.fromSaved) || root.isSessionComplete(i.id));
      return { sport: sportOf(e), entry: e, planned: extra ? 0 : i.min, done: done ? (actual.items.filter(a => a.id === i.id && a.kind === i.kind)[0] || i).min : 0 };
    });
    return { sessions, km: actual.sportKm || {} };
  }
  function readWeek(start, now) {
    const w = { start, end: addDays(start, 6), sports: {}, sessions: [], km: {} };
    for (let i = 0; i < 7; i++) {
      const d = readDay(addDays(start, i), now); w.sessions.push(...d.sessions);
      for (const k in d.km) w.km[k] = (w.km[k] || 0) + d.km[k];
    }
    GROUPS.forEach(([k]) => {
      const list = w.sessions.filter(s => s.sport === k);
      if (list.length) w.sports[k] = { count: list.length, planned: sum(list.map(s => s.planned)), done: sum(list.map(s => s.done)) };
    });
    w.planned = sum(w.sessions.map(s => s.planned)); w.done = sum(w.sessions.map(s => s.done));
    return w;
  }

  // ---- Which weeks to show ----
  const list = k => { const v = root._calRead(k, []); return Array.isArray(v) ? v.filter(e => (k !== 'workoutSchedule' && k !== 'trainingPlan') || !root._isAbandonedSession(e, k)) : []; };
  // The race being trained for: the next main race that has phased sessions, or any race that does.
  function planRace(now) {
    const entries = list('workoutSchedule').concat(list('trainingPlan')).filter(e => e && e.phase && isDate(e.date));
    const races = list('events').filter(e => e && isDate(e.date) && e.date >= now).sort((a, b) => a.date < b.date ? -1 : 1);
    const main = r => String(r.priority || 'A').toUpperCase() === 'A';
    for (const race of races.filter(main).concat(races.filter(r => !main(r)))) {
      const own = entries.filter(e => String(e.raceId) === String(race.id) && e.date <= race.date);
      if (own.some(e => !/^race$/i.test(e.phase))) return { race, entries: own };
    }
    return null;
  }
  const phaseName = p => { const s = String(p).trim().toLowerCase().replace(/-/g, ' '); return s === 'pre plan' ? 'Lead-in' : s.charAt(0).toUpperCase() + s.slice(1); };
  // One phase per week: the most common one. Race week belongs to the taper, and test weeks to the phase around them.
  function phasesFor(starts, entries) {
    const by = {};
    entries.forEach(e => { const p = phaseName(e.phase); if (p === 'Threshold' || p === 'Race') return; const k = monday(e.date); (by[k] = by[k] || {})[p] = (by[k][p] || 0) + 1; });
    const out = starts.map(s => by[s] ? Object.keys(by[s]).sort((a, b) => by[s][b] - by[s][a])[0] : null);
    for (let i = 0; i < out.length; i++) { if (!out[i]) out[i] = out[i - 1] || null; if (out[i] === 'Race week' && out[i - 1] === 'Taper') out[i] = 'Taper'; }
    for (let i = out.length - 2; i >= 0; i--) if (!out[i]) out[i] = out[i + 1];
    const runs = [];
    out.forEach((name, i) => { const last = runs[runs.length - 1]; if (last && last.name === name) last.count++; else runs.push({ name, from: i, count: 1 }); });
    return runs;
  }
  function range(now) {
    const here = monday(now), plan = planRace(now);
    let first, last;
    if (plan) {
      first = monday(plan.entries.map(e => e.date).sort()[0]); last = monday(plan.race.date);
      if (first > here) first = here;
    } else {
      const dates = list('workoutSchedule').concat(list('trainingPlan'), list('workouts')).map(e => e && e.date).filter(isDate).map(monday).sort();
      first = dates.find(d => d >= addDays(here, -7 * WEEKS_BACK)) || here; if (first > here) first = here;
      last = dates[dates.length - 1] || here; if (last < here) last = here;
    }
    if (weeksBetween(here, last) > MAX_WEEKS - 1) last = addDays(here, 7 * (MAX_WEEKS - 1));
    if (weeksBetween(first, last) > MAX_WEEKS - 1) first = addDays(last, -7 * (MAX_WEEKS - 1));
    const starts = []; for (let s = first; s <= last; s = addDays(s, 7)) starts.push(s);
    return { plan, starts, here };
  }
  function season(now) {
    now = now || today();
    return root.withCalendarBatch(() => {
      const { plan, starts, here } = range(now), races = list('events').filter(e => e && isDate(e.date));
      const weeks = starts.map(s => Object.assign(readWeek(s, now), { past: s < here, now: s === here, races: races.filter(r => r.date >= s && r.date <= addDays(s, 6)) }));
      const phases = plan ? phasesFor(starts, plan.entries) : [];
      // Lighter: clearly under the bigger of the two weeks before it. Only meaningful inside a plan.
      if (plan) weeks.forEach((w, i) => { const before = Math.max(0, ...weeks.slice(Math.max(0, i - 2), i).map(x => x.planned)); w.light = w.planned < before * 0.85; });
      return { race: plan && plan.race, weeks, phases, current: starts.indexOf(here) };
    });
  }
  const phaseAt = (S, i) => S.phases.find(p => i >= p.from && i < p.from + p.count) || null;
  const phaseText = (S, i) => { const p = phaseAt(S, i); return p && p.name ? `${p.name}, week ${i - p.from + 1} of ${p.count}` : ''; };

  // ---- Shared pieces ----
  const svg = d => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const CLOSE = svg('M6 6l12 12M18 6L6 18'), BACK = svg('M15 5l-7 7 7 7'), NEXT = svg('M9 5l7 7-7 7'), FLAG = svg('M5 22V3h14l-4 5 4 5H5');
  // ICONS is a top-level const in js/icons.js, so it is global but not on window.
  const icon = k => `<span class="to-ico" style="color:var(--to-${k})">${(typeof ICONS === 'object' && ICONS[ICON[k]]) || ''}</span>`;
  const count = (g, n) => `${n} ${n === 1 ? g[2] : g[3]}`;
  const groupsIn = w => GROUPS.filter(([k]) => w.sports[k]);
  const amount = (w, k) => w.past ? w.sports[k].done : w.sports[k].planned; // past weeks show what was done
  const parts = w => groupsIn(w).filter(([k]) => amount(w, k) > 0).map(([k]) => `<i style="flex:${Math.round(amount(w, k))} 0 0;background:var(--to-${k})"></i>`).join('');
  const dates = w => `${nice(w.start)} to ${w.start.slice(5, 7) === w.end.slice(5, 7) ? +w.end.slice(8) : nice(w.end)}`;

  function buttonHtml() {
    const now = today();
    const text = root.withCalendarBatch(() => {
      const r = range(now), i = r.starts.indexOf(r.here);
      const phase = r.plan && phaseAt({ phases: phasesFor(r.starts, r.plan.entries) }, i);
      if (phase && phase.name) return phase.name;
      const min = readWeek(r.here, now).planned;
      return min > 0 ? `${time(min)} this week` : '';
    });
    return `<button type="button" class="to-btn" onclick="TrainingOverview.open()">${svg('M4 20v-5M9 20v-9M14 20V5M19 20v-7').replace('<svg', '<svg class="icon"')}<span class="to-btn-text"><b>Training overview</b> <small>${esc(text)}</small></span>${svg('M9 5l7 7-7 7').replace('<svg', '<svg class="icon"')}</button>`;
  }

  // ---- This week ----
  function weekHtml(S) {
    const w = S.weeks[S.current], next = S.weeks[S.current + 1], phase = phaseText(S, S.current);
    const head = `<div class="to-muted">${esc(dates(w) + (phase ? ' · ' + phase : ''))}</div>`;
    if (!w.sessions.length) return `<div>${head}<div class="to-title" style="margin-top:6px">Nothing on your calendar this week</div></div><p class="to-muted">Workouts you add or log show up here, by sport.</p>` + (S.race ? '' : planPrompt());
    const lift = w.sports.strength ? w.sports.strength.planned : 0, left = Math.max(0, w.planned - w.done), pct = (a, b) => b > 0 ? Math.min(100, Math.round(a / b * 100)) : a > 0 ? 100 : 0;
    const metric = root.getDistanceUnit && root.getDistanceUnit() === 'km';
    const rows = groupsIn(w).map(g => {
      const s = w.sports[g[0]], km = w.km[g[0]] || 0;
      return `<div class="to-row">${icon(g[0])}<div><div class="to-between"><b>${g[1]}</b><b>${time(s.planned || s.done)}</b></div>
        <div class="to-track to-track--thin"><i style="width:${pct(s.done, s.planned)}%;background:var(--to-${g[0]})"></i></div>
        <div class="to-between to-muted"><span>${count(g, s.count)}${km > 0 ? ` · ${(metric ? km : km / 1.60934).toFixed(1)} ${metric ? 'km' : 'mi'} est.` : ''}</span><span>${time(s.done)} done</span></div></div></div>`;
    }).join('');
    const cardio = w.sessions.filter(s => s.planned > 0 && s.sport !== 'strength' && s.sport !== 'other').map(s => [s.planned, hardShare(s.entry)]);
    const total = sum(cardio.map(c => c[0])), known = cardio.filter(c => c[1] != null), hard = total ? Math.round(sum(known.map(c => c[0] * c[1])) / total * 100) : 0;
    const effort = total > 0 && sum(known.map(c => c[0])) >= total * 0.9 ? `<div><div class="to-between" style="font-size:0.86rem;font-weight:650"><span>Easy ${100 - hard}%</span><span>Moderate and hard ${hard}%</span></div>
      <div class="to-split" style="margin-top:8px"><i style="flex:${100 - hard} 0 0;background:var(--to-bar)"></i><i style="flex:${hard} 0 0;background:var(--color-brand)"></i></div></div>` : '';
    const ahead = next && S.race && next.planned > 0 ? `Next week is ${time(next.planned)}${next.light ? ', a planned lighter week' : ''}.` : '';
    return `<div>${head}<div class="to-big">${time(w.planned || w.done)} <small>${w.planned ? 'planned' : 'done'}</small></div>
      ${lift > 0 && w.planned - lift > 0.5 ? `<div class="to-muted">${time(w.planned - lift)} training + ${time(lift)} strength</div>` : ''}
      ${w.planned ? `<div class="to-track" style="margin:12px 0 8px"><i style="width:${pct(w.done, w.planned)}%"></i></div>
      <div class="to-between" style="font-size:0.88rem"><b>${time(w.done)} done</b><span class="to-muted">${left > 0.5 ? time(left) + ' to go' : 'All done'}</span></div>` : ''}</div>
      <div class="to-card">${rows}</div>${effort}${ahead ? `<div class="to-muted">${ahead}</div>` : ''}${S.race ? '' : planPrompt()}`;
  }
  const planPrompt = () => `<div class="to-card" style="padding:16px"><b>Training for something?</b><p class="to-muted" style="margin:4px 0 12px">Build a plan to see every week up to race day, with its phases.</p><button type="button" class="to-cta" data-to="build">Build my plan</button></div>`;

  // ---- Full season ----
  function chartHtml(S, st) {
    const zoom = S.phases[st.zoom], from = zoom ? zoom.from : 0, n = zoom ? zoom.count : S.weeks.length, shown = S.weeks.slice(from, from + n);
    const size = w => Math.max(w.planned, w.past ? w.done : 0) / 60;
    const top = Math.max(1, ...shown.map(size)), step = [0.5, 1, 2, 5, 10].find(x => top / x <= 4) || 20, max = top * 1.2, wide = n <= 16;
    const bar = (w, i) => {
      const at = from + i, on = at === st.sel, h = size(w) / max * 100, planned = w.planned / 60;
      // Selected: colored by sport. Past: an outline for the plan, filled up to what was done.
      const inside = on ? parts(w) : '<i style="flex:1;background:var(--to-done)"></i>';
      const fill = !w.past ? (on ? inside : '') : w.done > 0 ? `<div style="flex:none;height:${Math.round(w.done / 60 / size(w) * 100)}%;display:flex;flex-direction:column;gap:1px">${inside}</div>` : '';
      const label = `Week of ${nice(w.start)}, ${w.past ? time(w.done) + ' done of ' : ''}${time(w.planned)} planned${w.races.length ? ', race week' : ''}`;
      return `<button type="button" class="to-bar${w.past ? ' to-bar--past' : ''}${w.light ? ' to-bar--light' : ''}${at === 0 ? ' to-bar--first' : ''}" data-to="week" data-i="${at}" aria-pressed="${on}" tabindex="${on ? 0 : -1}" aria-label="${esc(label)}">${w.races.length ? `<span class="to-flag">${FLAG}</span>` : ''}${w.now ? '<span class="to-now">Now</span>' : ''}${wide && size(w) > 0 ? `<span class="to-hrs">${+(w.past ? w.done / 60 : planned).toFixed(1)}</span>` : ''}<span class="to-bar-fill" style="height:${h.toFixed(1)}%">${fill}</span></button>`;
    };
    const blocks = zoom ? [zoom] : S.phases.length ? S.phases : [{ name: '', from: 0, count: n }];
    const months = shown.map((w, i) => { const m = w.start.slice(5, 7); return i === 0 ? (wide && (n < 2 || shown[1].start.slice(5, 7) === m) ? MON[+m - 1] : '') : m !== shown[i - 1].start.slice(5, 7) ? MON[+m - 1] : ''; });
    const lines = []; for (let v = step; v <= top * 1.05; v += step) lines.push(`<div class="to-grid" style="bottom:calc((100% - ${S.phases.length ? 38 : 0}px) * ${(v / max).toFixed(4)} + ${S.phases.length ? 18 : 0}px)"><span>${v}h</span></div>`);
    const legend = [shown.some(w => !w.past && !w.light) && '<i style="background:var(--to-bar)"></i>' + (S.race ? 'Training' : 'Planned'), shown.some(w => !w.past && w.light) && '<i style="background:var(--to-light)"></i>Lighter week',
      shown.some(w => w.past) && '<i style="background:var(--to-done)"></i>Done', shown.some(w => w.past) && '<i style="border:1px solid var(--to-bar)"></i>Planned, not done', shown.some(w => w.races.length) && `<em style="display:inline-flex;color:var(--color-danger)">${FLAG}</em>Race`];
    return `<div><div class="to-chart"><div class="to-plot">${lines.join('')}${blocks.map((p, b) => `<div class="to-phase${b ? ' to-phase--line' : ''}${b % 2 ? ' to-phase--alt' : ''}${p.count / n < 0.1 ? (b === blocks.length - 1 ? ' to-phase--end' : ' to-phase--clip') : ''}" style="flex:${p.count} 1 0">${p.name ? `<div class="to-phase-name">${esc(p.name)}</div>` : ''}
      <div class="to-bars${wide ? ' to-bars--wide' : ''}">${S.weeks.slice(p.from, p.from + p.count).map((w, i) => bar(w, p.from - from + i)).join('')}</div>
      ${p.name ? `<div class="to-phase-from">${nice(S.weeks[p.from].start)}</div>` : ''}</div>`).join('')}</div>
      <div class="to-months" aria-hidden="true">${months.map(m => `<span>${m}</span>`).join('')}</div></div>
      <div class="to-legend">${legend.filter(Boolean).map(l => `<span>${l}</span>`).join('')}</div></div>`;
  }
  // What stands out in a week, from its own sessions.
  function highlights(w) {
    const out = w.races.map(r => `${r.name || 'Race'} on ${nice(r.date)}`), longest = k => Math.max(0, ...w.sessions.filter(s => s.sport === k).map(s => w.past ? s.done : s.planned));
    const trips = [...new Set(w.sessions.map(s => s.entry.trip).filter(t => typeof t === 'string'))];
    trips.forEach(t => out.push(t));
    if (w.sessions.some(s => s.entry.isThresholdTest)) out.push('Fitness tests');
    if (longest('bike') >= 60) out.push('Longest ride ' + time(longest('bike')));
    if (longest('run') >= 40) out.push('Longest run ' + time(longest('run')));
    return out.join('. ');
  }
  function detailHtml(S, st) {
    const w = S.weeks[st.sel], p = phaseAt(S, st.sel), biggest = S.race && !w.past && w.planned > 0 && w.planned === Math.max(...S.weeks.map(x => x.planned));
    const tag = w.now ? 'This week' : w.races.length ? 'Race week' : biggest ? 'Biggest week' : w.light ? 'Lighter week' : '';
    const rows = groupsIn(w).map(g => `<div class="to-mini">${icon(g[0])}<b>${g[1]}</b><span class="to-muted">${count(g, w.sports[g[0]].count)}</span><b>${w.past ? `${time(w.sports[g[0]].done)} of ${time(w.sports[g[0]].planned)}` : time(w.sports[g[0]].planned)}</b></div>`).join('');
    const note = highlights(w), last = p && S.weeks[p.from + p.count - 1];
    return `<div class="to-card to-week"><div class="to-week-nav"><button type="button" class="to-icon-btn" data-to="step" data-i="-1" aria-label="Previous week"${st.sel ? '' : ' disabled'}>${BACK}</button>
      <div aria-live="polite"><b>${dates(w)}</b><div class="to-muted">${esc(phaseText(S, st.sel))}</div></div>
      <button type="button" class="to-icon-btn" data-to="step" data-i="1" aria-label="Next week"${st.sel < S.weeks.length - 1 ? '' : ' disabled'}>${NEXT}</button></div>
      <div class="to-between" style="align-items:baseline"><div class="to-big" style="font-size:1.6rem">${w.past ? `${time(w.done)} <small>done of ${time(w.planned)}</small>` : time(w.planned)}</div><b style="font-size:0.82rem">${tag}</b></div>
      ${rows ? `<div class="to-split">${parts(w)}</div><div>${rows}</div>` : '<div class="to-muted">Nothing on your calendar this week.</div>'}
      ${note ? `<div class="to-note">${esc(note)}.</div>` : ''}${p && p.name ? `<div class="to-muted">${esc(p.name)} runs ${nice(S.weeks[p.from].start)} to ${nice(last.end)}.</div>` : ''}</div>`;
  }
  function seasonHtml(S, st) {
    const top = Math.max(...S.weeks.map(w => w.planned));
    const title = S.race ? `<div><div class="to-title">${esc(S.race.name || 'Your race')}</div><div class="to-muted">${new Date(S.race.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}. Biggest week ${time(top)}.</div></div>`
      : '<div><div class="to-title">Everything on your calendar</div><div class="to-muted">Every week you have added or logged training for.</div></div>';
    const chips = S.phases.length > 1 ? `<div class="to-chips" role="group" aria-label="Show">${[{ name: 'All' }].concat(S.phases).map((p, i) => `<button type="button" data-to="zoom" data-i="${i - 1}" aria-pressed="${st.zoom === i - 1}">${esc(p.name)}</button>`).join('')}</div>` : '';
    return title + chips + chartHtml(S, st) + detailHtml(S, st) + (S.race ? '<div class="to-muted">Future weeks can change as your plan adapts.</div>' : planPrompt());
  }

  // ---- Sheet ----
  let el = null, S = null, st = null, opener = null;
  function draw(focus) {
    const body = el.querySelector('.to-body'), y = body.scrollTop;
    el.querySelectorAll('[role="tab"]').forEach(t => { const on = t.dataset.tab === st.tab; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
    body.innerHTML = st.tab === 'week' ? weekHtml(S) : seasonHtml(S, st);
    body.scrollTop = focus ? y : 0;
    if (focus) { let f = el.querySelector(focus); if (f && f.disabled) f = el.querySelector('.to-bar[aria-pressed="true"]'); if (f) f.focus({ preventScroll: true }); }
  }
  function select(i) {
    st.sel = Math.max(0, Math.min(S.weeks.length - 1, i));
    if (st.zoom >= 0) st.zoom = S.phases.indexOf(phaseAt(S, st.sel));
  }
  function onClick(ev) {
    if (ev.target === el) return close();
    const b = ev.target.closest('[data-to]'); if (!b) return;
    const act = b.dataset.to, i = +b.dataset.i;
    if (act === 'close') return close();
    if (act === 'build') { close(); if (root.showTab) root.showTab('training'); return root.OnboardingV2 && root.OnboardingV2.openBuildPlan(); }
    if (act === 'tab') { st.tab = b.dataset.tab; return draw(); }
    if (act === 'week') { select(i); return draw('.to-bar[aria-pressed="true"]'); }
    if (act === 'step') { select(st.sel + i); return draw(`[data-to="step"][data-i="${i}"]`); }
    if (act === 'zoom') { st.zoom = i; const p = S.phases[i]; if (p && phaseAt(S, st.sel) !== p) st.sel = S.current >= p.from && S.current < p.from + p.count ? S.current : p.from; return draw(`[data-to="zoom"][data-i="${i}"]`); }
  }
  function onKey(ev) {
    if (ev.key === 'Escape') { ev.preventDefault(); return close(); }
    const step = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0, at = document.activeElement;
    if (step && at.classList.contains('to-bar')) { ev.preventDefault(); select(st.sel + step); return draw('.to-bar[aria-pressed="true"]'); }
    if (step && at.getAttribute('role') === 'tab') { ev.preventDefault(); st.tab = st.tab === 'week' ? 'season' : 'week'; draw(); return el.querySelector('[role="tab"][aria-selected="true"]').focus(); }
    if (ev.key === 'Tab') { // keep focus inside the sheet
      const f = [...el.querySelectorAll('button:not(:disabled)')].filter(b => b.tabIndex >= 0), first = f[0], last = f[f.length - 1];
      if (ev.shiftKey ? at === first : at === last) { ev.preventDefault(); (ev.shiftKey ? last : first).focus(); }
    }
  }
  function open() {
    if (el) return;
    S = season(); st = { tab: 'week', sel: S.current, zoom: -1 }; opener = document.activeElement;
    el = document.createElement('div'); el.className = 'to-overlay';
    el.innerHTML = `<div class="to-sheet" role="dialog" aria-modal="true" aria-label="Training overview"><div class="to-head"><div class="to-tabs" role="tablist"><button type="button" role="tab" data-to="tab" data-tab="week">This week</button><button type="button" role="tab" data-to="tab" data-tab="season">${S.race ? 'Full season' : 'All weeks'}</button></div><button type="button" class="to-icon-btn" data-to="close" aria-label="Close">${CLOSE}</button></div><div class="to-body"></div></div>`;
    el.addEventListener('click', onClick); document.addEventListener('keydown', onKey);
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    draw(); el.querySelector('[role="tab"]').focus({ preventScroll: true });
  }
  // The calendar calls this whenever it redraws, so an open sheet follows every change.
  function refresh() {
    if (!el) return;
    const start = S.weeks[st.sel].start, zoomed = st.zoom >= 0, body = el.querySelector('.to-body'), y = body.scrollTop, at = document.activeElement;
    const focus = body.contains(at) && at.dataset.to ? `[data-to="${at.dataset.to}"]${at.dataset.i ? `[data-i="${at.dataset.i}"]` : ''}` : null;
    S = season();
    const same = S.weeks.findIndex(w => w.start === start); st.sel = same < 0 ? S.current : same;
    st.zoom = zoomed ? S.phases.indexOf(phaseAt(S, st.sel)) : -1;
    el.querySelector('[data-tab="season"]').textContent = S.race ? 'Full season' : 'All weeks';
    draw(focus); body.scrollTop = y;
  }
  function close() {
    if (!el) return;
    document.removeEventListener('keydown', onKey); el.remove(); el = null; document.body.style.overflow = '';
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }

  root.TrainingOverview = { open, close, refresh, buttonHtml, season, phasesFor, phaseText, weekHtml, seasonHtml, hardShare };
})(window);
