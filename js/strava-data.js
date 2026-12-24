// strava-data.js: the one place that decides what may happen to Strava data.
//
// Strava's API Policy (June 2026) sets the rules enforced here:
//   5.3   never in AI features     -> withoutStrava() before building a prompt
//   6.2   cached at most 7 days    -> pruneLocal(), stamped by stravaFetchedAt
//   2.3   shown only to its owner  -> forAccount() strips it before any upload
// So imported activities live on the athlete's device only. They are never
// saved to our database, which also keeps them out of every coach view.
// Loads before db.js, which calls forAccount() and fromAccount().
(function () {
  "use strict";

  const MAX_AGE_MS = 7 * 86400000;
  // Sync looks back 30 days, so a deleted import can't return after 31.
  const HIDDEN_MS = 31 * 86400000;
  const CARD = "session-log-strava-";

  function isStravaWorkout(w) {
    return !!w && (w.source === "strava" || !!w.stravaId || String(w.id || "").startsWith("strava-"));
  }

  function withoutStrava(list) {
    return Array.isArray(list) ? list.filter(w => !isStravaWorkout(w)) : list;
  }

  function _isStravaCard(key, meta) {
    return key.startsWith(CARD) || !!(meta && meta.source === "strava");
  }

  function _cards(meta, keepStrava) {
    return Object.fromEntries(Object.entries(meta || {}).filter(([k, v]) => _isStravaCard(k, v) === keepStrava));
  }

  const _isMap = v => !!v && typeof v === "object" && !Array.isArray(v);

  function _read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
  }
  function _write(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

  // What may be saved to the account for a synced key.
  function forAccount(key, value) {
    if (key === "workouts") return withoutStrava(value);
    if (key === "completedSessions" && _isMap(value)) return _cards(value, false);
    return value;
  }

  // The account's copy, plus this device's own Strava imports.
  function fromAccount(key, value) {
    if (key === "workouts" && Array.isArray(value)) {
      const local = _read("workouts", []);
      return (Array.isArray(local) ? local.filter(isStravaWorkout) : []).concat(withoutStrava(value));
    }
    if (key === "completedSessions" && _isMap(value)) {
      return { ..._cards(value, false), ..._cards(_read("completedSessions", {}), true) };
    }
    return value;
  }

  function _isFresh(w, now) {
    const age = now - Date.parse(w.stravaFetchedAt);
    return age >= 0 && age < MAX_AGE_MS; // no stamp (imported before this rule) is not fresh
  }

  // Replaces this device's imports. Returns how many are kept.
  function setLocal(imports) {
    const workouts = _read("workouts", []);
    const own = Array.isArray(workouts) ? withoutStrava(workouts) : [];
    _write("workouts", imports.concat(own));
    const cards = _cards(_read("completedSessions", {}), false);
    imports.forEach(w => {
      cards["session-log-" + w.id] = { completedAt: w.completedAt, duration: w.duration || null, source: "strava" };
    });
    _write("completedSessions", cards);
    return imports.length;
  }

  function pruneLocal(now) {
    now = now || Date.now();
    const workouts = _read("workouts", []);
    if (!Array.isArray(workouts)) return;
    const imports = workouts.filter(isStravaWorkout), fresh = imports.filter(w => _isFresh(w, now));
    const cards = Object.entries(_read("completedSessions", {})).filter(([k, v]) => _isStravaCard(k, v)).length;
    if (fresh.length !== imports.length || cards > fresh.length) setLocal(fresh);
  }

  // Imports the athlete deleted in IronZ stay deleted after the next sync.
  function hide(list, now) {
    now = now || Date.now();
    const hidden = _read("stravaHidden", {});
    for (const id of Object.keys(hidden)) if (now - hidden[id] > HIDDEN_MS) delete hidden[id];
    (list || []).filter(isStravaWorkout).forEach(w => { hidden[String(w.stravaId || w.id)] = now; });
    _write("stravaHidden", hidden);
  }
  function hideAllLocal() { hide(_read("workouts", [])); }
  function isHidden(stravaId) { return !!_read("stravaHidden", {})[String(stravaId)]; }

  function clearLocal() {
    setLocal([]);
    ["stravaHidden", "stravaLastLocalSync"].forEach(k => localStorage.removeItem(k));
  }

  window.StravaData = {
    isStravaWorkout, withoutStrava, forAccount, fromAccount,
    setLocal, pruneLocal, hide, hideAllLocal, isHidden, clearLocal,
  };

  // Expired imports go before anything can show them, and again whenever a
  // long-open tab comes back into view.
  try { pruneLocal(); } catch {}
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) { try { pruneLocal(); } catch {} }
    });
  }
})();
