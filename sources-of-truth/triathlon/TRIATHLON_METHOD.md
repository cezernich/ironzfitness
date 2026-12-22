# IronZ triathlon method, v1.5.0

**Status: approved by the owner on 2026-12-21. Connected for admin accounts only.** Everyone else still gets triathlon plans from `js/planner.js` and the master spec. It must not open to other users until injury and illness changes are built.

- **Numbers** live only in `triathlon-rules.json` in this folder. This document explains them. If the two disagree, the JSON wins and this document has a bug.
- **Logic** is `js/triathlon-engine.js`: pure functions, no storage, network, clock or AI. It is the planned triathlon arc and weekly-volume stage of the Rule Engine (`js/plan-generator.js`), not a separate product path.
- **Workouts** are picked and built in `js/triathlon-workouts.js`: pure functions, run only so far.
- **Trips editor** is `js/triathlon-time-off.js`, used in Build Plan and from the race card.
- **Connection** is `js/triathlon-plan.js`: reads the athlete, builds workouts and calendar sessions, and decides who can use it. A race built this way is stamped `planEngine: "steady"`.
- **Browser copy:** after changing the JSON, run `node scripts/build-triathlon-rules.js`. A test fails if you forget.
- **Checks** are in `tests/triathlon-engine.test.js` and `tests/triathlon-plan.test.js`.
- **Versions:** each plan records the rules version that built it. Changing a number means a new version and a reviewed PR.
- **Existing plans are not updated.** Only races created after this was connected are stamped. A new A-race plan replaces the future sessions of the A race it takes over from; past sessions stay.

## How a plan gets built

1. **Questionnaire** gives race, date, goal, age, gender, weight, test numbers, recent training and hours available. Test numbers become a score per sport, which sets level.
2. **Plan length** comes from race and level (12 to 24 weeks). Anything earlier is maintenance.
3. **Peak week** is set from race, level and goal, then limited by time available and current training.
4. **Work backward** from the peak to a starting week at about 65% of it.
5. **Recovery weeks** are placed, then phases, sessions, the 80/20 split and tests.
6. **Checks** run on every week before the plan is shown.

## Phases

| Phase | Purpose | Length |
|---|---|---|
| Maintenance | Hold fitness, build toward the starting week | Whatever is left before the plan |
| Build (early) | Aerobic volume, threshold and VO2 | First half of build |
| Build (late) | Race-type intensity, brick runs start | Second half of build |
| Peak | Heaviest weeks, race-specific work | Sprint and Olympic 3 weeks, 70.3 4, Ironman 7 |
| Taper | Volume falls every week | 2 weeks, Ironman 3 |

## Planning numbers

**Plan length in weeks**

| | Beginner | Intermediate | Advanced |
|---|---|---|---|
| Sprint | 14 | 12 | 12 |
| Olympic | 16 | 14 | 14 |
| 70.3 | 20 | 18 | 18 |
| Ironman | 24 | 24 | 24 |

**Peak week hours, swim + bike + run (finish / get faster / PR).** Strength is extra.

| | Beginner | Intermediate | Advanced |
|---|---|---|---|
| Sprint | 4 / 5 / 6 | 5.5 / 6.5 / 8 | 7 / 8.5 / 10 |
| Olympic | 6 / 7 / 8 | 7.5 / 9 / 10.5 | 9 / 11 / 13 |
| 70.3 | 10 / 10.5 / 11 | 10.5 / 12 / 13 | 11.5 / 12.5 / 14* |
| Ironman | 12.5 / 13 / 14 | 13 / 15 / 17 | 15 / 17 / 18* |

*Rises to 15 (70.3) or 19 (Ironman) only for Advanced + PR athletes who say they have that many hours. 80/20's own top plans peak at 15.3 and 19.

**Highest sessions per week, swim/bike/run.** Late build is one rung lower, early build two. Fewer sessions are used if they would average under 45 minutes.

| | Finish | Get faster | PR |
|---|---|---|---|
| Beginner | 2/3/2 | 2/3/2 | 2/3/3 |
| Intermediate | 2/3/3 | 3/3/3 | 3/4/3 |
| Advanced | 3/3/3 | 3/4/4 | 4/4/4 |

Always at least 3 rides a week, except race week. Race caps: Sprint 3/3/3, Olympic 3/4/3, 70.3 3/4/4, Ironman 4/4/4.

**Long session caps in minutes (beginner / intermediate / advanced)**

| | Long ride | Long run |
|---|---|---|
| Sprint | 75 / 90 / 120 | 45 / 60 / 75 |
| Olympic | 120 / 150 / 180 | 75 / 90 / 100 |
| 70.3 | See next table | 105 / 115 / 120 |
| Ironman | See next table | 180 / 180 / 180 |

**Three hours is the longest run for anyone.** It is a ceiling, not a target. Most athletes land below it, because the long run is also held to 60% of peak run time on 3 runs (65% on 2, 55% on 4) and to the 10% growth rule.

**Longest ride for 70.3 and Ironman, based on tested bike power**

| | Finish | Get faster | PR | Never below | Never above |
|---|---|---|---|---|---|
| 70.3 (share of estimated bike split) | 104% | 115% | 127% | 2:30 | 4:00 |
| Ironman (share of estimated bike split) | 90% | 100% | 110% | 4:30 | 6:00 |

- **Estimated split** comes from FTP per kg, the same test behind the bike score. Athletes are not asked to predict their time. Before the bike test, it is estimated from level.
- **Age and gender are not applied here.** The score compares athletes with their peers; the split needs their real speed.
- **Weekly hours still limit it.** In peak, the long ride can be up to 70% of ride time with 3 rides, or 65% with 4. The 10% growth rule also applies.
- **Warning:** the athlete is told if the longest ride stays under 65% of the estimated split.
- Sprint and Olympic use fixed caps, since training rides are longer than the race.
- The ratios, limits and speed estimates are proposed values to check against real athletes.

**How the hard 20% splits (moderate / high)**

| | Early build | Late build | Peak and taper |
|---|---|---|---|
| Sprint | 50 / 50 | 35 / 65 | 25 / 75 |
| Olympic | 50 / 50 | 45 / 55 | 40 / 60 |
| 70.3 | 40 / 60 | 55 / 45 | 70 / 30 |
| Ironman | 40 / 60 | 60 / 40 | 85 / 15 |

The peak hours, long-session caps and splits are proposed coaching values, not numbers taken from the book.

## Sport scores

Each sport gets 1 to 99, adjusted for age and gender. **33 is the beginner/intermediate line and 67 is the intermediate/advanced line**, using the app's existing level tables. It is a score, not a percentile.

| Sport | Measured by |
|---|---|
| Swim | 400 and 200 times: (400 time - 200 time) / 2 = pace per 100 |
| Bike | FTP divided by weight in kg |
| Run | 5K time |

Overall score is 45% bike, 35% run, 20% swim, and sets the athlete's level (today the live app uses the best sport). Workouts within each sport follow that sport's own score. Without test numbers, level defaults to intermediate until the first tests are done.

## Weak sport help

Gap = average of the other two scores minus this one. Needs all three scores. Applies in build and peak.

| Weakest sport | 20+ behind | 40+ behind |
|---|---|---|
| Swim | +1 swim | +2 swims in build, +1 in peak (max 5) |
| Bike | +1 ride (max 4), more ride time | Same, with a larger time shift in build |
| Run | More run time, no extra run | Same |

Extra time comes evenly from the other two sports. The bike keeps at least 42% of weekly time. Runs are not added because each extra run carries more injury risk. Total hours do not rise.

## Starting point

| Input | If answered | If skipped |
|---|---|---|
| Swim, bike and run hours in a normal recent week | Start at or near the total, split the way the athlete trains now | Half of peak hours, at least 3, split for the race |
| Longest ride, last 2 months | Week 1 is at most 10% longer (or 10 min) | Table below |
| Longest run, last 2 months | Week 1 is at most 10% longer (or 5 min) | Table below |
| Hours available in biggest week | Caps the peak | No cap |

**Default longest session in minutes, ride and run (beginner / intermediate / advanced)**

| | Ride | Run |
|---|---|---|
| Sprint | 45 / 60 / 75 | 20 / 30 / 45 |
| Olympic | 60 / 75 / 90 | 30 / 45 / 60 |
| 70.3 | 75 / 100 / 120 | 40 / 60 / 75 |
| Ironman | 90 / 120 / 150 | 45 / 70 / 90 |

**Each sport starts where the athlete is.** The split moves from their current one to the race split by the middle of build. Every session stays at least 20 minutes (swim) or 25 (ride, run), and a large run load is spread over up to 4 runs.

The question asks for a normal week, not a 4-week average, because one week off sick or away makes an average read too low. Strength is not counted.

If week 1 is not completed, the plan should restart from what was actually done (not built yet).

## Choosing days

- The athlete picks at least 4 training days, a long run day and a long ride day.
- **Days a week suggested:** 7 for advanced athletes and for intermediate athletes with a get faster or PR goal. 6 for beginners and for intermediate athletes who want to finish. The athlete can change it.
- **With 7 days, one day is protected.** It holds at most one easy swim or ride of 60 minutes or less, never a run, and may be left empty. Recovery, taper and race weeks still have a full rest day.
- Everyone whose suggestion is 6 keeps a full rest day every week, even if they pick all 7.
- More days spread the same sessions out. They don't add training hours.
- Hard rides and hard runs are never on the same or neighbouring days. If the chosen days make that impossible, the hard run becomes easy and the athlete is told.
- One session per sport per day (brick runs aside) and at most 3 sessions a day. Easy sessions that don't fit are left out and the athlete is told.
- Strength goes on hard days.

## Trips and time off

The athlete adds a name, dates, how much they can train, and which sports are possible there. Trips can be added when building the plan or later from the race card.

| Choice | What happens on those days |
|---|---|
| Train less | About 35% less time, half the hard work |
| Rest week | Easy only, at most 60 minutes a session, no strength |
| Completely off | Nothing scheduled |

- Sports that aren't possible there are removed, not swapped for more of another.
- 4 or more trip days in a week make it the recovery week, and the 3 or 4 week rhythm restarts after it.
- No fitness tests on a trip or next to a race.
- **Missed training is never added back.**
- After days completely off, volume and long sessions restart lower: 85% after 5 days, 75% after 10, 60% after 21.
- The athlete is warned if a rest week or full time off lands in peak, or if they are fully off for two weeks or more.

## B races

| Race | Easy days before / after | That week becomes a recovery week |
|---|---|---|
| Sprint triathlon, 5K, 10K | 2 / 2 | No |
| 70.3 | 4 / 6 | Yes |
| Marathon | 4 / 7 | Yes |
| Ironman | 7 / 14 | Yes |
| Anything else, including Hyrox | 3 / 3 | Yes |

No strength on those days and no session on race day. Adding, changing or removing a B race rebuilds the plan around it.

The trip and B race numbers are proposed coaching values to check against real athletes.

## Short notice

- Under the recommended length: a shortened plan with a warning. This always covers races under 12 weeks away.
- Under 6 weeks: no plan.

## Fixed rules

- 80% of weekly minutes easy; each sport between 75% and 85% in loading weeks. Strength is excluded.
- Weekly hours rise no more than 10% from the last loading week.
- Long rides and runs grow no more than 10% past the longest recent one (or 10 and 5 minutes when that is larger).
- Peak is never more than 2.25x recent weekly hours.
- Recovery week at least every 4th week, 35% less volume, a little intensity kept. Usually every 3rd week from age 50. Some blocks run 3 weeks so the peak lands correctly.
- At most 2 hard bike/run days a week in early build, 3 in late build and peak. Never back to back, never a hard ride and hard run on the same day. Swims never count as a hard day, so a hard ride then a hard swim is fine.
- At least one full rest day, or one short easy day in loading weeks for athletes training 7 days.
- **Tests (FTP, run threshold, CSS)** follow these rules, in every phase including maintenance:
  - A sport with a number from the last 8 weeks is first tested in the first recovery week. An undated number counts as recent.
  - A sport with no number, or an older one, is tested from week 2. Week 1 is never a test week: train by feel first.
  - After that, each sport is tested again in recovery weeks, about every 8 weeks, never less than 5 weeks apart.
  - At least one day without a test between any two tests. The swim test stays off the long days. If it doesn't fit, it waits for the next recovery week, so a week often tests bike and run, and the next recovery week tests swim.
  - Never within 30 days of the race, on a trip, or next to a tune-up race.
- Brick runs come off the long ride in late build and peak. Their minutes count as run volume.
- Race week has short openers only.

## Zones

Six zones, with the same names in every sport. They are the zones for the whole app, not only triathlon plans: settings, calendar and workouts all read them from `triathlon-rules.json` through `js/ironz-zones.js`. Each sport's zones come from one test: FTP for the bike, threshold pace for the run, and CSS for the swim. Run threshold pace comes from a threshold test, or from a 5K time (5K pace x 1.06).

| Zone | Name | Bike, % of FTP | Run, % of threshold pace* | Swim, % of CSS pace* | Heart rate, % of threshold HR (run / bike) |
|---|---|---|---|---|---|
| Z1 | Recovery | Under 55 | Slower than 129 | Slower than 112 | Under 85 / under 81 |
| Z2 | Easy | 55 to 75 | 114 to 129 | 106 to 112 | 85 to 89 / 81 to 89 |
| Z3 | Steady | 76 to 90 | 106 to 113 | 103 to 105 | 90 to 94 / 90 to 93 |
| Z4 | Threshold | 91 to 105 | 99 to 105 | 98 to 102 | 95 to 99 / 94 to 99 |
| Z5 | Hard | 106 to 120 | 90 to 98 | 94 to 97 | 100 and up |
| Z6 | Max | Over 120 | Faster than 90 | Faster than 94 | None. Heart rate is too slow to show it. |

*Pace is time per mile or per 100, so a bigger number is slower.

- **Bike** uses the standard power ranges, so they match power meters and other apps.
- **Run and heart rate** follow Joe Friel's published zones, with his top zones merged into Z5 and his fastest pace zone used as Z6.
- **Swim** is IronZ's own proposal and is the least proven. Check it against real swims.
- **Z6** is short all-out work, about 10 to 30 seconds with full recovery. A few strides don't make a day hard.
- Every workout step shows the athlete's own numbers when they have tested that sport. Without a test, steps use the zone name and feel.

## Deciding easy or hard

The easy line is the top of Z2. Z1 and Z2 count toward the easy 80%. Z3 to Z5 count toward the hard 20%. Workouts aim for the middle of Z2, because the top of Z2 is where easy days drift too hard.

| Sport | First choice | Fallback | Easy means at or below |
|---|---|---|---|
| Swim | Pace | Effort | 106% of CSS pace |
| Bike | Power | Heart rate | 75% of FTP |
| Run | Pace | Heart rate | 114% of threshold pace |

Heart rate line: the top of Z2 (89% of threshold heart rate) when known, otherwise 78% of max heart rate. With neither, use effort (4 out of 10 or less).

## Race-day targets

| Race | Bike, % of FTP (beginner / intermediate / advanced) | Run | Swim |
|---|---|---|---|
| Ironman | 65-70 / 68-73 / 72-77 | Z2 / Z2 / Z2-3 | Z2 / Z2-3 / Z3 |
| 70.3 | 72-77 / 75-80 / 78-84 | Z2-3 / Z3 / Z3 | Z2-3 / Z3 / Z3-4 |
| Olympic | 83-88 / 85-90 / 88-94 | Z3-4 / Z4 / Z4 | Z3-4 / Z4 / Z4 |
| Sprint | 90-95 / 92-98 / 95-102 | Z4 / Z4-5 / Z4-5 | Z4 / Z4-5 / Z4-5 |

- Bike targets follow published age-group pacing. Most age-group Ironman rides land around 65 to 75% of FTP, so an Ironman bike is upper Z2 for almost everyone.
- Run and swim targets are coaching values to check against real races.
- The plan preview shows them in the athlete's own numbers.

## Run workouts

A workout is its zone, rep length and recovery. Those never change. Only the count does: reps, rounds, or the longest piece. Changing the zone, rep length or recovery makes a different workout.

| Workout | Set | Range | Zone |
|---|---|---|---|
| Pick-Ups | 1 min hard, 1 min easy | 5 to 10 | Z4 |
| Hill Repeats | 1 min uphill by feel, 2 min jog down | 6 to 12 | Z5 effort |
| Short Bursts | 3 min, 2 min jog | 3 to 8 | Z5 |
| Threshold Repeats | 8 min, 2 min jog | 2 to 5 | Z4 |
| Steady Blocks | 10 min, 1 min jog | 2 to 6 | Z3 |
| Fast Finish | Easy run, last 15 to 30 min faster | One block | Z3 |
| Countdown | 5-4-3-2-1 min, 2 min jog between (1 min after the 2) | Starts at 4, 5 or 6 min | Z4, then Z5 for the 2 and the 1 |
| Gear Changes | 6 min Z3, 3 min Z4, 1 min Z5 without stopping, 3 min jog between rounds | 2 to 5 rounds | Z3 to Z5 |

**When each is used** (loading weeks rotate through the list in order)

| | Workouts |
|---|---|
| Maintenance | Hill Repeats, Threshold Repeats, Countdown |
| Build (early) | Short Bursts, Threshold Repeats, Countdown |
| Build (late) | Threshold Repeats, Gear Changes, then Short Bursts (sprint, Olympic) or Steady Blocks (70.3, Ironman) |
| Peak | Sprint: Short Bursts, Countdown, Threshold Repeats. Olympic: Threshold Repeats, Short Bursts, Gear Changes. 70.3 and Ironman: Steady Blocks, Gear Changes, Fast Finish |
| Recovery weeks | Pick-Ups |
| Taper | Threshold Repeats, or Steady Blocks for 70.3 and Ironman |

**How the count is set**

- The first time is the bottom of the range for beginners, one more for intermediate, two more for advanced.
- Each time a workout comes back it can go up by one. Taper stays below the most reached.
- It never uses more hard minutes than the week allows, or more than these in one run:

| | Beginner | Intermediate | Advanced |
|---|---|---|---|
| Z5 | 12 | 18 | 24 |
| Z4 | 24 | 32 | 40 |
| Z3, and all hard work together | 40 | 50 | 60 |

- Leftover hard time becomes one or two Z3 pieces of 5 to 10 minutes. The rest is easy running, so a week can end up easier than 80/20 (about 82% easy on average), never harder.
- If a workout can't fit, the next one in the list is tried, then Pick-Ups, then an easy run.

**Warm-up and cool-down count toward the session time and are never squeezed**

| Fastest zone in the main set | Warm-up | Cool-down |
|---|---|---|
| Z5 | 15 min with 4 strides | 10 min |
| Z4 | 12 min with 3 strides | 8 min |
| Z3 | 10 min | 5 min |
| Any, in a session under 45 min | 8 min, with 2 strides for Z4 and Z5 | 5 min |

A Fast Finish warms up in its own easy running. A run off the bike has no warm-up. Easy runs under 20 minutes have neither.

**Strides** are 20 seconds at Z6 with 40 seconds easy. One easy run in each loading week gets 6, 8 or 10 by level. They don't count as hard.

## Midweek check

- **Input:** hard minutes completed so far.
- **Rule:** the week has a hard-minute budget. Remaining hard work is trimmed to what is left. Under 10 minutes left becomes easy.
- **Output:** the changed sessions, with the reason.
- **Guardrail:** it only removes intensity. Missed hard work is never added back.

## Design choices worth knowing

| Original idea | v1 does | Why |
|---|---|---|
| Long run at most 30% of run volume | Cap by run count: 60% (2 runs), 50% (3 or 4), plus the minute cap | With 3 runs, the longest is always at least a third |
| Test every 6 weeks | Recovery weeks, about 8 weeks apart | A 6-week clock collides with 4-week cycles |
| General + race-specific blocks | Maintenance, build, peak, taper | One simple four-phase structure |

## Where the live app differs today

- The master spec uses 70/30 for Get Faster and PR in peak. This method replaces that for triathlon once connected.
- The master spec sizes phases as percentages of plan length. This uses fixed lengths.
- Its triathlon session table differs from the rungs above.

## Training history questions in Build Plan

All can be skipped. The first four are built. Strava prefill and heart rate are not built yet.

1. Swim, bike and run hours in a normal recent week
2. Longest ride in the last 2 months
3. Longest run in the last 2 months
4. Hours available in the biggest week
5. Max or threshold heart rate

Race, date, goal, birthday, gender, weight, swim 400/200, FTP, run times, days and long days are already asked.

## Not built yet

- Richer workouts. Sessions now carry basic sets whose time and hard minutes match the plan.
- Injury, sleep, HRV and pain overrides; CTL; Hyrox-specific training
- Weekly 80/20 report and the screens for the midweek check
- Rescoring and rebuilding future weeks after each test
