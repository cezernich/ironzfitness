// IronZ zones for the whole app: Z1 Recovery, Z2 Easy, Z3 Steady, Z4 Threshold, Z5 Hard, Z6 Max.
// The numbers live only in sources-of-truth/triathlon/triathlon-rules.json ("zones") and are worked out by
// TriathlonEngine.zones. This file turns them into the strings the settings screen and calendar show,
// and brings zones saved before IronZ zones existed up to date.
(function (root) {
  'use strict';
  const VERSION = 'ironz-1';
  const SPORT = { running: 'run', biking: 'bike', swimming: 'swim' };
  const DESC = [
    'Very easy. Warm-ups, cool-downs and recovery.',
    'Easy and conversational. Most of your training.',
    'Moderately hard. Ironman effort and tempo work.',
    'Hard. About your 1-hour race effort.',
    'Very hard. VO2 max repeats and short races.',
    'All-out, 10 to 30 seconds. Strides and sprints.',
  ];
  const DIST = { mile: 1609.344, '1mile': 1609.344, '5k': 5000, '10k': 10000, halfmarathon: 21097.5, half: 21097.5, marathon: 42195 };
  const pad = n => String(n).padStart(2, '0');
  const clock = sec => { const s = Math.round(sec); return Math.floor(s / 60) + ':' + pad(s % 60); };
  const seconds = v => { if (typeof v === 'number') return v; const p = String(v || '').split(':').map(Number); return p.length > 1 && p.every(Number.isFinite) ? p.reduce((t, n) => t * 60 + n, 0) : 0; };
  const rules = () => root.TRIATHLON_RULES;
  const names = () => rules().zones.names;

  // Run threshold pace (seconds per mile) from any race time: convert to a 5K, then 5K pace x 1.06.
  function thresholdPaceFromRace(meters, sec) {
    if (!(meters > 0 && sec > 0)) return null;
    return sec * Math.pow(5000 / meters, 1.06) / 3.10686 * rules().zones.thresholdPaceOver5k;
  }
  // The one number each sport's zones come from, read from a saved trainingZones entry.
  function anchor(sport, e) {
    if (!e) return null;
    if (sport === 'biking') { const f = parseFloat(e.ftp); return f > 0 ? f : null; }
    if (sport === 'swimming') { const c = parseFloat(e.css || e.cssPace || e.tPaceSec); return c > 0 ? c : seconds(e.tPaceStr) || null; }
    const m = DIST[String(e.referenceDist || '').toLowerCase().replace(/[\s-]+/g, '')], t = seconds(e.referenceTime);
    if (m && t) return thresholdPaceFromRace(m, t);
    return seconds(e.thresholdPace) || null;
  }
  // Six bands for one sport from its anchor: { zone, name, lo, hi }. For pace, lo is the slower edge.
  function bands(sport, value) {
    if (!value || !root.TriathlonEngine) return null;
    const a = sport === 'biking' ? { ftp: value } : sport === 'swimming' ? { cssSecPer100: value } : { thresholdSecPerMile: value };
    return root.TriathlonEngine.zones(a, rules())[SPORT[sport]] || null;
  }
  // "139-188 W", "7:47-8:48/mi", "slower than 2:00/100m". Same wording as workout steps.
  function text(sport, b) {
    if (!b) return '';
    if (sport === 'biking') return b.hi == null ? `over ${b.lo - 1} W` : b.lo == null ? `under ${b.hi} W` : `${b.lo}-${b.hi} W`;
    const u = sport === 'running' ? '/mi' : '/100m';
    return b.lo == null ? `slower than ${clock(b.hi)}${u}` : b.hi == null ? `faster than ${clock(b.lo)}${u}` : `${clock(b.hi)}-${clock(b.lo)}${u}`;
  }
  // The z1..z6 object saved in trainingZones, in the shape the settings screen and calendar read.
  function zonesFrom(sport, value) {
    const list = bands(sport, value);
    if (!list) return null;
    const key = sport === 'biking' ? 'wattRange' : 'paceRange', out = {};
    list.forEach(b => { out['z' + b.zone] = { name: b.name, [key]: text(sport, b) }; });
    return out;
  }
  // Rewrites saved zones that were worked out the old way. Runs once per saved entry; returns true if it changed anything.
  function refreshStored() {
    let all;
    try { all = JSON.parse(root.localStorage.getItem('trainingZones') || 'null'); } catch { return false; }
    if (!all || typeof all !== 'object' || !rules() || !root.TriathlonEngine) return false;
    let changed = false;
    Object.keys(SPORT).forEach(sport => {
      const e = all[sport];
      if (!e || typeof e !== 'object' || e.zonesVersion === VERSION) return;
      const z = zonesFrom(sport, anchor(sport, e));
      if (!z) return;
      all[sport] = Object.assign({}, e, { zones: z, zonesVersion: VERSION });
      changed = true;
    });
    if (!changed) return false;
    root.localStorage.setItem('trainingZones', JSON.stringify(all));
    if (typeof root.DB !== 'undefined' && root.DB && root.DB.syncKey) root.DB.syncKey('trainingZones');
    return true;
  }
  // Rows for the settings screen: number, name, description.
  const rows = () => names().map((name, i) => ({ num: i + 1, name, desc: DESC[i] }));

  const api = { VERSION, DESC, names, rows, thresholdPaceFromRace, anchor, bands, text, zonesFrom, refreshStored, clock };
  root.IronZones = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
