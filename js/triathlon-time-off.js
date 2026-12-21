// Trips and time off for triathlon-engine plans.
// One editor, used in the Build Plan wizard and in a dialog opened from the race card.
(function (root) {
  'use strict';
  const T = () => root.TriathlonPlan, SPORTS = [['swim', 'Swim'], ['bike', 'Bike'], ['run', 'Run']];
  let items = [], hostId = null, raceDate = null;

  function open(id, list, date) { hostId = id; raceDate = date; items = (list || []).map(x => Object.assign({}, x, { sports: x.sports ? x.sports.slice() : null })); render(); }

  function render() {
    const host = document.getElementById(hostId); if (!host) return;
    const esc = T().esc, L = T().LEVEL;
    host.innerHTML = items.map((x, i) => `
      <div class="ob-v2-week-preview" data-trip="${i}" style="margin-bottom:12px;padding:14px">
        <div class="ob-v2-form-group"><label for="trip-name-${i}">What is it?</label><input type="text" id="trip-name-${i}" maxlength="40" placeholder="Ski trip" value="${esc(x.name || '')}" oninput="TriathlonTimeOff.set(${i},'name',this.value)" /></div>
        <div style="display:flex;gap:10px">
          <div class="ob-v2-form-group" style="flex:1;min-width:0"><label for="trip-start-${i}">First day</label><input type="date" id="trip-start-${i}" value="${esc(x.start || '')}" max="${esc(raceDate || '')}" onchange="TriathlonTimeOff.set(${i},'start',this.value)" /></div>
          <div class="ob-v2-form-group" style="flex:1;min-width:0"><label for="trip-end-${i}">Last day</label><input type="date" id="trip-end-${i}" value="${esc(x.end || '')}" max="${esc(raceDate || '')}" onchange="TriathlonTimeOff.set(${i},'end',this.value)" /></div>
        </div>
        <div class="ob-v2-section-label">How much can you train?</div>
        <div class="ob-v2-chips">${Object.keys(L).map(k => `<button type="button" class="ob-v2-chip${x.level === k ? ' is-selected' : ''}" aria-pressed="${x.level === k}" onclick="TriathlonTimeOff.set(${i},'level','${k}',1)">${L[k][0]}</button>`).join('')}</div>
        <p class="ob-v2-notif-hint">${L[x.level][1]}</p>
        ${x.level === 'off' ? '' : `<div class="ob-v2-section-label">What can you do there?</div><div class="ob-v2-chips">${SPORTS.map(([k, n]) => { const on = !x.sports || x.sports.includes(k); return `<button type="button" class="ob-v2-chip${on ? ' is-selected' : ''}" aria-pressed="${on}" onclick="TriathlonTimeOff.sport(${i},'${k}')">${n}</button>`; }).join('')}</div>`}
        <button type="button" class="ob-v2-btn-skip" onclick="TriathlonTimeOff.remove(${i})">Remove</button>
      </div>`).join('') + '<button type="button" class="ob-v2-btn-skip" onclick="TriathlonTimeOff.add()">+ Add a trip or time off</button>';
  }
  const add = () => { items.push({ name: '', start: '', end: '', level: 'lighter', sports: null }); render(); };
  const remove = i => { items.splice(i, 1); render(); };
  const set = (i, k, v, redraw) => { items[i][k] = v; if (k === 'start' && v && !items[i].end) { items[i].end = v; redraw = 1; } if (redraw) render(); };
  function sport(i, k) { const now = items[i].sports || SPORTS.map(s => s[0]), next = now.includes(k) ? now.filter(s => s !== k) : now.concat(k); items[i].sports = next.length === 3 ? null : next; render(); }

  // Returns clean values, or throws a message the athlete can act on.
  function value() {
    return items.map(x => {
      const name = String(x.name || '').trim() || 'Time off';
      if (!x.start || !x.end) throw new Error(`Add the first and last day for "${name}", or remove it.`);
      if (x.end < x.start) throw new Error(`"${name}" ends before it starts. Check the dates.`);
      if (x.sports && !x.sports.length) return { name, start: x.start, end: x.end, level: 'off' };
      return Object.assign({ name, start: x.start, end: x.end, level: x.level }, x.sports && x.level !== 'off' ? { sports: x.sports } : {});
    }).sort((a, b) => a.start < b.start ? -1 : 1);
  }

  // ---- Dialog on the race card ----
  function openDialog(raceId) {
    const race = loadEvents().find(e => e.id === raceId); if (!race || !T().handles(race)) return;
    closeDialog();
    const el = document.createElement('div'); el.id = 'tri-time-off-overlay'; el.className = 'quick-entry-overlay is-open'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Trips and time off');
    el.innerHTML = `<div class="quick-entry-modal" style="max-height:88vh;overflow:auto"><h2 class="ob-v2-h2">Trips and time off</h2><p class="ob-v2-subtitle">Your plan gets easier around these days and never makes you catch up.</p><div id="tri-time-off-list"></div><p id="tri-time-off-error" class="ob-v2-callout ob-v2-callout--warning" role="alert" hidden></p><button type="button" class="ob-v2-btn-primary" onclick="TriathlonTimeOff.saveDialog('${T().esc(raceId)}')">Update My Plan</button><button type="button" class="ob-v2-btn-skip" onclick="TriathlonTimeOff.closeDialog()">Cancel</button></div>`;
    document.body.appendChild(el); open('tri-time-off-list', (race.triInputs || {}).timeOff, race.date); if (!items.length) add();
  }
  function closeDialog() { const el = document.getElementById('tri-time-off-overlay'); if (el) el.remove(); }
  function saveDialog(raceId) {
    const err = document.getElementById('tri-time-off-error');
    try {
      const timeOff = value(), events = loadEvents(), race = events.find(e => e.id === raceId);
      race.triInputs = Object.assign({}, race.triInputs, { timeOff });
      T().plan(race); // proves it can be built before anything is saved
      if (!root._regeneratePlanForRace(race)) throw new Error('Your plan could not be updated. Nothing was changed.');
      saveEvents(events); closeDialog();
      if (typeof renderTrainingInputs === 'function') renderTrainingInputs();
      if (typeof renderCalendar === 'function') renderCalendar();
      if (typeof root.showToast === 'function') root.showToast('Your plan is updated.');
    } catch (e) { if (err) { err.textContent = e.message; err.hidden = false; err.scrollIntoView({ block: 'center' }); } }
  }
  root.TriathlonTimeOff = { open, add, remove, set, sport, value, openDialog, closeDialog, saveDialog };
})(window);
