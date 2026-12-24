// strava-data.js: the one place that decides what may happen to Strava data.
//
// Strava's API Policy bars its data from AI features (5.3). Anything that
// puts workout history into an AI prompt must go through withoutStrava().
(function () {
  "use strict";

  function isStravaWorkout(w) {
    return !!w && (w.source === "strava" || !!w.stravaId || String(w.id || "").startsWith("strava-"));
  }

  function withoutStrava(list) {
    return Array.isArray(list) ? list.filter(w => !isStravaWorkout(w)) : list;
  }

  window.StravaData = { isStravaWorkout, withoutStrava };
})();
