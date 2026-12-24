// "Your Plan" at the top of the Training tab: the one place to see, change, switch or delete a race and its plan.
// The main race drives the plan. Tune-up races only make the days around them easier.
(function (root) {
  'use strict';
  // The same words are in Build My Plan (index.html, data-race-goal). tests/your-plan.test.js keeps them matching.
  const GOALS = [
    ['finish', 'Finish', 'Fewest hours. Get to the line feeling good.'],
    ['get_faster', 'Get faster', 'A solid step up in training.'],
    ['pr', 'Set a PR', 'The most hours.'],
  ];
  const RUN_GOAL = { finish: 'finish', get_faster: 'time', pr: 'compete' }; // what the older planner reads
  const SPORTS = [
    { id: 'triathlon', types: [['sprint', 'Sprint Triathlon'], ['olympic', 'Olympic Triathlon'], ['halfIronman', 'Half Ironman (70.3)'], ['ironman', 'Full Ironman (140.6)']] },
    { id: 'running', types: [['fiveK', '5K'], ['tenK', '10K'], ['halfMarathon', 'Half Marathon'], ['marathon', 'Marathon']] },
    { id: 'cycling', types: [['centuryRide', 'Century Ride'], ['granFondo', 'Gran Fondo']] },
  ];
  const KEYS = ['events', 'raceEvents', 'trainingPlan', 'workoutSchedule'];
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const isMain = r => String(r.priority || 'A').toUpperCase() === 'A';
  const sportOf = type => SPORTS.find(s => s.types.some(t => t[0] === type)) || null;
  const label = type => { const s = sportOf(type), t = s && s.types.find(x => x[0] === type); return t ? t[1] : ((root.RACE_LABEL && root.RACE_LABEL(type)) || type); };
  const upcoming = () => read('events', []).filter(e => e && e.date && !e.isPastRace && e.date >= today()).sort((a, b) => a.date < b.date ? -1 : 1);
  const sessionsFor = id => read('workoutSchedule', []).concat(read('trainingPlan', [])).filter(e => e && String(e.raceId) === String(id) && e.date >= today() && e.discipline !== 'race').sort((a, b) => a.date < b.date ? -1 : 1);
  const daysTo = date => Math.round((new Date(date + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 864e5);
  const countdown = date => { const d = daysTo(date); return d === 0 ? 'Race day' : d === 1 ? '1 day to go' : `${d} days to go`; };
  const nice = date => new Date(date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  // Older saves used time/compete. Unknown goals stay unknown instead of quietly becoming Finish.
  const goalOf = r => { const g = r.goal || r.runGoal; return { time: 'get_faster', compete: 'pr', speed: 'get_faster' }[g] || (GOALS.some(x => x[0] === g) ? g : ''); };

  // ---- Cards ----
  const btn = (text, call, cls) => `<button type="button" class="yp-btn${cls ? ' ' + cls : ''}" onclick="${call}">${text}</button>`;
  function mainCard(r, extra) {
    const s = sessionsFor(r.id), now = s[0], g = GOALS.find(x => x[0] === goalOf(r));
    const status = now ? [now.phase && !/^race/i.test(now.phase) ? `${esc(now.phase)} phase` : '', `${s.length} workouts ahead`].filter(Boolean).join(' · ') : 'No upcoming workouts';
    return `<div class="race-card yp-card" data-race="${esc(r.id)}">
      <div class="race-card-top"><span class="race-priority-badge priority-a">Main race</span><span class="race-countdown">${countdown(r.date)}</span></div>
      <div class="race-card-name">${esc(r.name || label(r.type))}</div>
      <div class="race-card-meta">${esc(label(r.type))} · ${nice(r.date)}${g ? ' · Goal: ' + g[1] : ''}</div>
      <div class="race-card-detail">${status}</div>
      <div class="yp-actions">
        ${now ? '' : btn('Build my workouts', `YourPlan.rebuild('${esc(r.id)}')`, 'yp-btn--main')}
        ${btn('Change race', `YourPlan.edit('${esc(r.id)}')`)}
        ${btn('Change training', `YourPlan.training('${esc(r.id)}')`)}
        ${r.planEngine && root.TriathlonTimeOff ? btn('Trips and time off', `TriathlonTimeOff.openDialog('${esc(r.id)}')`) : ''}
        ${extra || ''}
        ${btn('Delete plan', `YourPlan.remove('${esc(r.id)}')`, 'yp-btn--danger')}
      </div></div>`;
  }
  function tuneUpCard(r) {
    return `<div class="race-card yp-card" data-race="${esc(r.id)}">
      <div class="race-card-top"><span class="race-priority-badge priority-b">Tune-up race</span><span class="race-countdown">${countdown(r.date)}</span></div>
      <div class="race-card-name">${esc(r.name || label(r.type))}</div>
      <div class="race-card-meta">${esc(label(r.type))} · ${nice(r.date)}</div>
      <div class="yp-actions">${btn('Change race', `YourPlan.edit('${esc(r.id)}')`)}${btn('Make this my main race', `YourPlan.makeMain('${esc(r.id)}')`)}${btn('Remove', `YourPlan.remove('${esc(r.id)}')`, 'yp-btn--danger')}</div></div>`;
  }
  // extras(race) lets the caller add buttons, such as the gear checklist.
  function cards(extras) {
    const all = upcoming(), main = all.filter(isMain), other = all.filter(r => !isMain(r));
    if (!all.length) return '';
    const note = main.length ? '' : '<p class="hint">You don\'t have a main race, so no race plan is running. Pick one below, or build a new plan.</p>';
    return note + main.map(r => mainCard(r, extras && extras(r))).join('') + other.map(tuneUpCard).join('');
  }

  // ---- Changes ----
  // Every change is all or nothing: if the new plan can't be built, everything goes back to how it was.
  function commit(change) {
    const before = KEYS.map(k => [k, localStorage.getItem(k)]);
    try {
      change();
      KEYS.forEach(k => { if (localStorage.getItem(k) !== before.find(b => b[0] === k)[1]) sync(k); });
    } catch (e) {
      before.forEach(([k, v]) => { if (localStorage.getItem(k) === v) return; if (v == null) localStorage.removeItem(k); else { localStorage.setItem(k, v); sync(k); } });
      throw e;
    } finally { refresh(); }
  }
  function sync(k) { const D = typeof DB !== 'undefined' && DB; if (!D) return; if (k === 'events') D.syncEvents(); else if (k === 'workoutSchedule') D.syncSchedule(); else if (k === 'trainingPlan') D.syncTrainingPlan(); else D.syncKey(k); }
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  // Completed and past sessions stay. Upcoming ones for these races go.
  function dropUpcoming(ids) {
    const gone = new Set(ids.map(String)), meta = typeof loadCompletionMeta === 'function' ? loadCompletionMeta() : {}, now = today();
    ['trainingPlan', 'workoutSchedule'].forEach(k => write(k, read(k, []).filter(e => !e || !gone.has(String(e.raceId)) || e.date < now
      || e.date === now && !!meta[k === 'trainingPlan' ? `session-plan-${e.date}-${e.raceId}` : `session-sw-${e.id}`])));
  }
  // Workouts from an old plan that were never done: past, tied to a race `isOld` picks, and not completed.
  // Anything the athlete logged or ticked off stays.
  function withoutUnfinished(list, key, isOld) {
    const now = today(), meta = read('completedSessions', {}), logged = new Set(read('workouts', []).map(w => w && w.completedSessionId).filter(Boolean));
    return (list || []).filter(e => {
      if (!e || !e.raceId || !(e.date < now) || !isOld(String(e.raceId))) return true;
      const id = key === 'trainingPlan' ? `session-plan-${e.date}-${e.raceId}` : `session-sw-${e.id}`;
      return !!meta[id] || logged.has(id);
    });
  }
  function buildMain() {
    const main = upcoming().filter(isMain)[0];
    if (!main) return;
    // The older planner replaces every entry for the race. Keep the days already behind the athlete.
    const kept = read('trainingPlan', []).filter(e => e && String(e.raceId) === String(main.id) && e.date <= today() && e.discipline !== 'race');
    if (!root._regeneratePlanForRace(main)) throw new Error('Your plan could not be updated, so nothing was changed.');
    if (main.planEngine) return;
    const days = new Set(kept.map(e => e.date));
    write('trainingPlan', kept.concat(read('trainingPlan', []).filter(e => !e || String(e.raceId) !== String(main.id) || !days.has(e.date))));
  }
  function refresh() {
    ['renderTrainingInputs', 'renderTrainingConflicts', 'renderTrainingBlocksSection', 'renderCalendar'].forEach(f => { try { if (typeof root[f] === 'function') root[f](); } catch (e) { console.warn('[YourPlan] ' + f, e && e.message); } });
  }
  const toast = m => { if (typeof root.showToast === 'function') root.showToast(m); };
  // Build Plan keeps its own copy of the race. Leave it stale and the next edit would undo this one.
  const sameRace = (a, b) => a && b && a.name === b.name && a.date === b.date;

  function saveRace(id, next) {
    commit(() => {
      const events = read('events', []), i = events.findIndex(e => e && e.id === id), old = events[i];
      if (i < 0) throw new Error('That race is no longer here. Close this and try again.');
      if (events.some(e => e && e.id !== id && e.date === next.date && !e.isPastRace)) throw new Error('You already have a race on that day.');
      const race = Object.assign({}, old, next, next.goal ? { runGoal: RUN_GOAL[next.goal] } : {});
      if (JSON.stringify(race) === JSON.stringify(old)) return;
      events[i] = race; write('events', events);
      write('raceEvents', read('raceEvents', []).filter(r => !sameRace(r, old)));
      const planChanged = ['date', 'type'].some(k => old[k] !== race[k]) || isMain(race) && goalOf(old) !== next.goal;
      if (planChanged) { const m = upcoming().filter(isMain)[0], had = isMain(race) || m && sessionsFor(m.id).length; dropUpcoming([id]); if (had) buildMain(); }
    });
  }
  function makeMain(id) {
    const all = upcoming(), next = all.find(r => r.id === id), old = all.filter(r => isMain(r) && r.id !== id); if (!next) return;
    if (old.length && !root.confirm(`Make ${next.name || label(next.type)} your main race? Your upcoming workouts will be rebuilt for it, and ${old[0].name || label(old[0].type)} becomes a tune-up race.`)) return;
    try {
      commit(() => {
        const from = old.find(r => r.planEngine), sport = sportOf(next.type), tri = sport && sport.id === 'triathlon';
        write('events', read('events', []).map(e => {
          if (!e) return e;
          if (e.id === id) {
            const r = Object.assign({}, e, { priority: 'A' });
            if (from && tri) { r.planEngine = from.planEngine; r.triInputs = from.triInputs; r.goal = goalOf(e) || goalOf(from); delete r.level; }
            else { const o = old.find(x => sportOf(x.type) === sport && x.preferences); if (o && !r.preferences) { r.preferences = o.preferences; if (o.longDay != null) r.longDay = o.longDay; if (o.daysPerWeek) r.daysPerWeek = o.daysPerWeek; } }
            return r;
          }
          if (!old.some(o => o.id === e.id)) return e;
          const r = Object.assign({}, e, { priority: 'B' }); delete r.planEngine; delete r.triInputs; delete r.supersedes; return r;
        }));
        write('raceEvents', []);
        dropUpcoming(old.map(r => r.id).concat(id));
        ['trainingPlan', 'workoutSchedule'].forEach(k => write(k, withoutUnfinished(read(k, []), k, x => x !== String(id))));
        buildMain();
      });
      toast('Your plan is rebuilt for your new main race.');
    } catch (e) { root.alert(e.message); }
  }
  function remove(id) {
    const r = read('events', []).find(e => e && e.id === id); if (!r) return;
    const mainRace = upcoming().filter(isMain)[0], hadPlan = !!mainRace && sessionsFor(mainRace.id).length > 0;
    const name = r.name || label(r.type), main = isMain(r), left = upcoming().filter(e => e.id !== id && !isMain(e)).length;
    if (!root.confirm(main ? `Delete ${name} and its workouts? Workouts you've completed stay.${left ? ' Your tune-up races stay too, and you can make one your main race.' : ''}` : `Remove ${name}? Your plan will be rebuilt without the easy days around it.`)) return;
    try {
      commit(() => {
        write('events', read('events', []).filter(e => !e || e.id !== id));
        write('raceEvents', read('raceEvents', []).filter(x => !sameRace(x, r)));
        dropUpcoming([id]);
        if (main) ['trainingPlan', 'workoutSchedule'].forEach(k => write(k, withoutUnfinished(read(k, []), k, x => x === String(id))));
        // A main race with no workouts has nothing to rebuild.
        if (!main && hadPlan) buildMain();
      });
      toast(main ? 'Plan deleted.' : 'Race removed.');
    } catch (e) { root.alert(e.message); }
  }
  function rebuild(id) {
    try { commit(() => { const r = upcoming().find(e => e.id === id); if (!r || !root._regeneratePlanForRace(r)) throw new Error('Your workouts could not be built. Use "Change training" to check your answers.'); }); toast('Your workouts are ready.'); } catch (e) { root.alert(e.message); }
  }
  function training(id) { if (root.OnboardingV2 && root.OnboardingV2.openBuildPlanEdit) root.OnboardingV2.openBuildPlanEdit(null, id); }

  // ---- Change race dialog ----
  function edit(id) {
    const r = read('events', []).find(e => e && e.id === id); if (!r) return; close();
    const sport = sportOf(r.type), g = goalOf(r), main = isMain(r), el = document.createElement('div');
    el.id = 'yp-edit-overlay'; el.className = 'quick-entry-overlay is-open'; el.style.cssText = 'display:flex;z-index:10001'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Change race');
    el.onclick = e => { if (e.target === el) close(); };
    el.innerHTML = `<div class="quick-entry-modal" style="max-width:460px;padding:24px;max-height:88vh;overflow:auto">
      <h3 style="margin:0 0 4px">Change race</h3>
      <p class="hint">${main ? 'A new date, distance or goal rebuilds your upcoming workouts. Completed workouts stay.' : 'Your plan gets easier around this race.'}</p>
      <div class="form-row"><label for="yp-name">Race name</label><input type="text" id="yp-name" maxlength="60" value="${esc(r.name || '')}" /></div>
      ${sport ? `<div class="form-row"><label for="yp-type">Distance</label><select id="yp-type">${sport.types.map(t => `<option value="${t[0]}"${t[0] === r.type ? ' selected' : ''}>${t[1]}</option>`).join('')}</select></div>` : ''}
      <div class="form-row"><label for="yp-date">Race date</label><input type="date" id="yp-date" value="${esc(r.date)}" min="${today()}" /></div>
      ${main ? `<div class="form-row"><label id="yp-goal-label">Goal</label><div class="ob-v2-race-goals" role="radiogroup" aria-labelledby="yp-goal-label">${GOALS.map(x => `<button type="button" role="radio" aria-checked="${x[0] === g}" class="ob-v2-race-goal${x[0] === g ? ' is-selected' : ''}" data-yp-goal="${x[0]}" onclick="YourPlan.pickGoal(this)"><span class="ob-v2-race-goal-title">${x[1]}</span><span class="ob-v2-race-goal-desc">${x[2]}</span></button>`).join('')}</div></div>` : ''}
      ${main ? '<p class="hint">Changing to a different sport? Use Build My Plan instead.</p>' : ''}
      <p id="yp-error" class="ob-v2-callout ob-v2-callout--warning" role="alert" hidden></p>
      <div style="display:flex;gap:8px;margin-top:12px"><button type="button" class="btn-primary" style="flex:1" onclick="YourPlan.save('${esc(id)}')">Save</button><button type="button" class="btn-secondary" style="flex:1" onclick="YourPlan.close()">Cancel</button></div></div>`;
    document.body.appendChild(el);
  }
  function pickGoal(btn) { document.querySelectorAll('[data-yp-goal]').forEach(b => { b.classList.toggle('is-selected', b === btn); b.setAttribute('aria-checked', String(b === btn)); }); }
  function close() { const el = document.getElementById('yp-edit-overlay'); if (el) el.remove(); }
  function save(id) {
    const v = k => { const el = document.getElementById(k); return el ? el.value.trim() : undefined; }, err = document.getElementById('yp-error');
    try {
      const date = v('yp-date'), goals = [...document.querySelectorAll('[data-yp-goal]')], picked = goals.find(b => b.classList.contains('is-selected')), goal = goals.length ? (picked ? picked.dataset.ypGoal : '') : undefined, type = v('yp-type'), next = { name: v('yp-name') || label(type || '') };
      if (!date || Number.isNaN(Date.parse(date))) throw new Error('Add a race date.');
      if (date < today()) throw new Error('That date has passed. Pick one in the future.');
      if (daysTo(date) > 730) throw new Error('That is more than 2 years away. Check the year.');
      if (goal === '') throw new Error('Pick a goal. It decides how hard your plan is.');
      next.date = date; if (type) next.type = type; if (goal) next.goal = goal;
      saveRace(id, next); close(); toast('Saved.');
    } catch (e) { if (err) { err.textContent = e.message; err.hidden = false; } }
  }

  root.YourPlan = { cards, edit, save, close, saveRace, makeMain, remove, rebuild, training, pickGoal, goalOf, label, withoutUnfinished, GOALS };
})(window);
