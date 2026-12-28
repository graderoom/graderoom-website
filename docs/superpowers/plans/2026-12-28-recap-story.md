# Recap Story Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tap-through, animated story of a Bellarmine student's semester that ends in a shareable type card.

**Architecture:** `server/recap.js` is pure functions that turn a user doc into finished slide data. `dbClient.js` loads the user and
saves only the school-wide count of each type. The grades page gets a small shell; the player, slides and styles load the first time a story opens.

**Tech Stack:** Node 22, Express, EJS, MongoDB, plain browser JS (Web Animations, canvas). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-28-recap-story-design.md`. The look and motion reference is
`docs/superpowers/specs/2026-12-28-recap-story-mockup.html` ("the mockup" below). Read both first.

## Global Constraints

- Called "Recap" everywhere. The word "wrapped" appears in no copy and no new code.
- Bellarmine only. The old `wrapped.*` fields and `wrapped_built` collection are not touched. Nothing new is written to user docs.
- Hypothetical data (added assignments, edited scores) is never read. The student's saved weights are used only to work out grades while PowerSchool is locked.
- The share image has no percent, letter grade or name.
- Copy never comments on a falling grade, a late or missing assignment, or a low final grade.
- Class, teacher and assignment names go into the page with `textContent` or canvas text, never as HTML.
- Slide colors are fixed. Class colors come from `_appearance.classColors[classIndex % length]`.
- Animate only `transform` and `opacity`, apart from drawn lines and the foil. Reduced motion shows each end state at once.
- Percentages are rounded to one decimal before they are compared, subtracted or shown.
- Work on a branch, `recap-story`. End every commit message with the session's `Co-Authored-By` line.

**Needs:** `npm ci`, MongoDB on 27017 for `npm test`, and Redis on 6379 to open the site. None of these are on the machine this plan was
written on. `node server/recapTests.js` needs only `npm ci`.

## Review Focus

1. A year-long class has the same name in both semesters: last semester's syncs must not leak into its line (Task 1).
2. Two classes share a name (two Study Halls): sync history is stored by name, so neither may appear in slides 4 to 6 (Task 2).
3. A teacher types a due date in the wrong year: the weeks must not stretch to it (Task 1).
4. A class has no final percent when the story opens: it is left out of slides 4 to 7, never `NaN` or `false%` (Task 2).
5. A class or assignment name is very long or contains HTML: it fits, and shows as typed (Tasks 5, 6 and 8).

## Files

| File | Job |
|---|---|
| `server/recap.js` (new) | Semester dates, every rule and threshold, `buildStory()` |
| `server/recapFixtures.js` (new) | Builds user docs the way syncs would; used by tests and the local seed |
| `server/recapTests.js` (new) | Rule tests, run alone or from `dbTests.js` |
| `server/process_recap.js` (new) | Forked job that counts types |
| `server/dbClient.js`, `routes.js`, `graderoom.js`, `npm_commands.js`, `dbTests.js`, `package.json` | Loading, route, schedule, scripts, tests |
| `views/partials/user/recap_card.ejs` (new), `navbar.ejs` | Shell, lazy loader, menu item, opening by itself |
| `public/js/recap.js` (new) | Player: stage, taps, keys, progress, animation helpers |
| `public/js/recap_slides.js` (new) | The seven slides |
| `public/js/recap_share.js` (new) | The share image |
| `public/css/recap.css` (new) | All Recap styles |

## The story object

`buildStory()` returns this, and `GET /recap` sends it. Every later task relies on these names.

```js
{
  eligible: true, term: "26-27", semester: "S1", name: "Alex" /* or null */, since: "August",
  pile:  {count, perWeek, classes: [{classIndex, count}]},
  week:  null | {start: "2026-10-12", count, busiest: {date, count},
                 days: [{date, items: [{name, classIndex}], more}]},   // Mon-Fri, plus Sat/Sun only if used; items max 4
  graph: null | {kind: "comeback" | "finish" | "run" | "steady", className, classIndex, points: [{x, percent}], // x is 0..1
                 low: null | {date, percent}, final, change, weeks, run},
  mover: null | {name, className, classIndex, gotten, possible, change},
  race:  null | {weeks, lanes: [{className, classIndex, percents, final}], winners: [classIndex], passed: null | className},
  type:  {id: "comeback" | "finisher" | "perfect" | "frontrunner" | "streak" | "steady" | "juggler", share: null | number},
  stats: {assignments, worstWeek, perfect, days, topClass}
}
```

A student below the bar gets `{eligible: false}`. No grades that semester, or a semester that isn't configured, gives `null`.

---

### Task 1: Semesters and grade history

**Files:** Create `server/recap.js`, `server/recapFixtures.js`, `server/recapTests.js`.

**Interfaces, produces:**
- `recapSemesters: {[school]: {[term]: {[semester]: {start, end, drop}}}}` in ms, `end` exclusive
- `openSemesters(school, grades, now, production) -> [{term, semester}]`, newest first, only those with classes in `grades`
- `weekStarts(classes, range) -> number[]`: Monday 00:00 local, from the week of `start` to the week of the last due date before `end`
- `calculatePercent(grades, weights) -> number | null`: the same sum as `getOverallGrade()` in `public/js/authorized_index.js`, without added weights. `weights` is the class's entry in
  `user.weights[term][semester]`, `{className, hasWeights, weights: {[category]: number | null}}`. No entry, `hasWeights: false`, or any null weight means plain points, as on that page
- `percentSteps(user, cls, range, weights) -> [{entry, percent: number | null}]`, oldest first, one for each sync of that semester
- `gradeHistory(user, cls, range, weights) -> [{t, percent}]`, oldest first, from the known steps
- `finalPercent(user, cls, range, weights) -> number | null`: worked out when `cls.ps_locked`, otherwise the stored percent
- `weekly(history, weeks) -> (number | null)[]`: last value known by the end of each week
- Fixtures: `userFrom(steps, extra = {})`, where a step is `{at: ms, locked?: true, term?, semester?, classes: [{name, percent, grades: [assignment]}]}` and
  `assignment(psaid, date, gotten, possible, extra = {})`. It returns `{school, grades, alerts: {lastUpdated}, visitDays: [], loggedIn: [], personalInfo, ...extra}`, with
  `changeData` in the exact shape `updateGradesFromUser()` (`dbClient.js`) writes, including an empty `overall` when locked.

- [ ] **Step 1: Write the failing tests** in `recapTests.js`, as `exports.run = (check) => {...}` where `check(actual, expected, name)`. Run directly, the file uses
  `assert.deepStrictEqual`, prints each failure and exits 1 on any. `D(m, d, y = 2026)` is a local date in ms.

```js
let range = {start: D(8, 13), end: D(12, 28), drop: D(5, 31, 2027)};
let a = (id, date) => assignment(id, date, 9, 10);
let steps = [
    {at: D(9, 1), classes: [{name: "Chem", percent: 88, grades: [a(1, "08/31/2026")]}]},
    {at: D(10, 16), classes: [{name: "Chem", percent: 76.4, grades: [a(1, "08/31/2026"), a(2, "10/15/2026")]}]},
    {at: D(12, 18), classes: [{name: "Chem", percent: 91.2, grades: [a(1, "08/31/2026"), a(2, "10/15/2026"), a(3, "12/17/2026")]}]}
];
let line = (u) => gradeHistory(u, u.grades["26-27"].S1[0], range).map(p => p.percent);
check(line(userFrom(steps)), [88, 76.4, 91.2], "History is rebuilt from the saved old values");
check(line(userFrom([{at: D(8, 14), term: "25-26", semester: "S2", classes: [{name: "Chem", percent: 60, grades: [a(90, "05/01/2026")]}]},
    {at: D(8, 20), term: "25-26", semester: "S2", classes: [{name: "Chem", percent: 65, grades: [a(90, "05/01/2026"), a(91, "05/02/2026")]}]}, ...steps])),
    [88, 76.4, 91.2], "Last semester's class of the same name stays out");
let hw = (id, date, got) => assignment(id, date, got, 20), exam = (id, date, got) => assignment(id, date, got, 100, {category: "Tests"});
let w = (tests, homework) => ({className: "Bio", hasWeights: true, weights: {Tests: tests, Homework: homework}});
let one = [hw(1, "08/31/2026", 18), exam(2, "09/01/2026", 80)], two = [...one, exam(3, "10/01/2026", 90)], three = [...two, hw(4, "11/01/2026", 20)];
let bio = (at, percent, grades, locked = false) => ({at, locked, classes: [{name: "Bio", percent, grades}]});
let bioLine = (steps, weights) => { let u = userFrom(steps); return gradeHistory(u, u.grades["26-27"].S1[0], range, weights).map(p => p.percent); };
let bioFinal = (steps, weights) => { let u = userFrom(steps); return finalPercent(u, u.grades["26-27"].S1[0], range, weights); };
let around = [bio(D(9, 2), 83, one), bio(D(10, 2), false, two, true), bio(D(11, 2), 88, three)];
check(calculatePercent(two, w(70, 30)), 86.5, "Weighted percent");
check(calculatePercent(two, {...w(70, null)}), 188 / 220 * 100, "A missing weight means plain points");
check(bioLine(around, w(70, 30)), [83, 86.5, 88], "Grades are worked out while PowerSchool is locked");
check(bioLine(around, w(30, 70)), [88], "Weights that don't match PowerSchool's own grade aren't used");
check(bioLine(around.slice(0, 2), w(70, 30)), [83, 86.5], "Still locked at the end");
check(bioFinal(around.slice(0, 2), w(70, 30)), 86.5, "A locked final is worked out");
check(bioFinal([around[0], bio(D(10, 2), 83, two, true)], w(70, 30)), 86.5, "A percent copied into a locked sync isn't the final");
check(bioFinal([around[0], bio(D(10, 2), 83, two, true)], w(30, 70)), null, "No final when it is locked and the weights are off");
check(line(userFrom([{at: D(8, 20), classes: [{name: "Chem", percent: false, grades: []}]}, ...steps])), [88, 76.4, 91.2], "No grade yet starts the line later");
let weeks = weekStarts([{grades: [a(1, "10/15/2026"), a(2, "10/15/2062")]}], range);
check([weeks[0], weeks.at(-1)], [D(8, 10), D(10, 12)], "A mistyped year doesn't stretch the weeks");
check(weekly([{t: D(8, 20), percent: 90}, {t: D(9, 2), percent: 95}], [D(8, 10), D(8, 17), D(8, 24), D(8, 31)]), [null, 90, 90, 95], "Weeks hold the last known value");
check(openSemesters("bellarmine", {"26-27": {S1: [{}]}}, D(1, 5, 2027), true), [], "Nothing opens before its drop");
check(openSemesters("bellarmine", {"26-27": {S1: [{}]}}, D(1, 5, 2027), false), [{term: "26-27", semester: "S1"}], "Everything is open off production");
check(openSemesters("ndsj", {"26-27": {S1: [{}]}}, D(7, 1, 2027), true), [], "Other schools have none");
```

- [ ] **Step 2: Run them.** `node server/recapTests.js`. Expected: fails, `Cannot find module './recap'`.
- [ ] **Step 3: Implement.** Bellarmine's entries: Fall `{start: Aug 13 2026, end: Dec 28 2026, drop: May 31 2027}`; Spring `{start: Jan 6 2027, end: May 31 2027, drop: May 31 2027}`, with
  a comment that Spring's dates and both drops are provisional until Task 9. `percentSteps` walks the entries with `start <= timestamp < end`, newest first:

```js
// grades: the class's assignments as of the entry being looked at. After each entry, undo it:
//   drop its `added` ids, put its `modified` old copies back, and return its `removed` ones
// after: the percent PowerSchool gave as of that entry, or undefined when a lock hid it
let after = cls.overall_percent;
for (let entry of entries) {
    if (entry.ps_locked) {
        steps.unshift({entry, percent: worked out from grades});
        // A locked sync keeps the last percent it had, or false. The past-years sync can fill in a real one later
        if (after === false || !cls.ps_locked && entry === entries[0]) after = undefined;
    } else {
        steps.unshift({entry, percent: after === undefined ? worked out from grades : after === false ? null : after});
    }
    // then: take the old overall_percent if it was saved, undo the entry, and stop once every current psaid has been seen as added
}
```

  A saved `false` that comes from a locked sync also means hidden, so decide `false` or `undefined` by whether the next older entry is locked. The newest entry's own percent is the stored final when `cls.ps_locked` is
  false, even if that entry was locked. **Worked-out percents are used only if the weights check out:** at the newest step where PowerSchool's percent is known, the sum rounded to that percent's decimals is within 0.1 of it. If they don't,
  worked-out steps are `null`. If no percent is known anywhere, trust the weights. `gradeHistory` drops null steps, rounds, and drops points equal to the one before, keeping the first and last.

- [ ] **Step 4: Run them.** Expected: every check passes, exit 0.
- [ ] **Step 5: Commit** `Add Recap semesters and rebuild grade history from syncs`.

---

### Task 2: Slide rules

**Files:** Modify `server/recap.js`, `server/recapFixtures.js`, `server/recapTests.js`.

**Interfaces**
- Consumes Task 1. `weights` is `user.weights?.[term]?.[semester] ?? []`, matched by `className`. A **track** is `{className, classIndex, final, history, weekly, grades}`.
- Produces `makeTracks(user, classes, range, weeks, weights, nonAcademic: Set<string>) -> track[]`, with `final` from `finalPercent`, `pileSlide(classes, weeks)`, `weekSlide(classes, weeks)`, `graphSlide(tracks, weeks)`,
  `moverSlide(user, tracks, range)` and `raceSlide(tracks, weeks)`, each returning its part of the story object. Also `isGraded(g)` and `isPerfect(g)`.
- Fixtures: `full()`, the mockup's student: 143 assignments, 11 due the week of Oct 12 (2, 1, 3, 1, 4), the mockup's five classes and percentages, "Unit 6 Test" 48/50 as the only change
  in a sync that moves Chemistry up 3.1.

- [ ] **Step 1: Write the failing tests.** From `full()`: `pile.count` 143, `pile.perWeek` 8; `week.start` "2026-10-12", `week.count` 11, `busiest` `{date: "2026-10-16", count: 4}`;
  `graph` kind "comeback", `low.percent` 76.4, `final` 91.2, `change` 14.8, `weeks` 9; `mover` `{name: "Unit 6 Test", gotten: 48, possible: 50, change: 3.1}`; `race.winners` is
  Spanish alone, `race.passed` "English". Then one check for each edge, naming the rule in the message:
  - week: a most of 4 gives `null`, 5 gives a slide; 6 on one day gives 4 items and `more: 2`; two equal weeks give the later; a Saturday due date adds a sixth day
  - graph: a rise of 5 counts and 4.9 doesn't; a low 2 weeks in doesn't count; a climb with no earlier higher point isn't a comeback; with no comeback it falls to finish, then run (5 in a
    row, not 4), then steady (range 3, not 3.1); finish and steady at 79.9 final give `null`, at 80 give a slide
  - mover: 0.5 counts and 0.4 doesn't; two graded assignments in one sync give `null`; a locked sync counts when the weights check out and gives `null` when they don't; one graded plus one ungraded still counts; a removal in the same class gives `null`; a drop gives `null`
  - race: 2 classes give `null`; 5 weeks of history give `null`; 95.04 and 95.01 are both winners; 9 classes give the 8 highest; a lead change 4 weeks from the end gives `passed: null`
  - tracks: a non-academic class, a class with no final percent, and both of two classes sharing a name are left out
- [ ] **Step 2: Run them.** `node server/recapTests.js`. Expected: the new checks fail, `makeTracks is not a function`.
- [ ] **Step 3: Implement**, with every threshold in one `const RULES = {...}` at the top. What the spec leaves open:
  - Week and pile count all listed assignments; the pile isn't limited to dated weeks. `perWeek = Math.round(count / weeks.length)`.
  - Lows come from `history`; "steady", "finish" and race use `weekly`. "Last 4 weeks" is `weekly.at(-1) - weekly.at(-5)`. "After its fourth week" is index 4 on.
  - A comeback's earlier point must be at least 2 above the low. Among several, the biggest `change` wins.
  - A mover needs exactly one id among graded `added` plus all `modified` for that class, nothing `removed`, and a known percent in `percentSteps` on both sides.
- [ ] **Step 4: Run them.** Expected: all pass.
- [ ] **Step 5: Commit** `Add the rules behind each Recap slide`.

---

### Task 3: Types and the whole story

**Files:** Modify `server/recap.js`, `server/recapFixtures.js`, `server/recapTests.js`.

**Interfaces**
- Produces `activeDays(user, range) -> number[]` and `longestStreak(days) -> number` (as in `git show 275527d:server/dbHelpers.js`, `wrappedActiveDays` and `wrappedLongestStreak`),
  `pickType({graph, race, tracks, graded, days}) -> id` and `buildStory(user, term, semester, nonAcademic = new Set()) -> story`, with `type.share` null.
- Fixtures: `sparse()` (30 assignments, one sync), `falling()` (every class drops), `longNames()` (`full()` with "AP United States History and Government" and an assignment named
  `<img src=x onerror=alert(1)> Chapter 14 Free Response Practice`), `tooFew()` (19 assignments).

- [ ] **Step 1: Write the failing tests**
  - One user per type gives that id, checked at its threshold and just under: average up 1.5 over 4 weeks; 10 perfect scores and 30%; a class leading 80% of weeks; 14 days in a row; every class within 3. Nothing else fitting gives "juggler".
  - A user who fits both comeback and streak is "comeback".
  - `buildStory(full())` has type "comeback" and `stats` `{assignments: 143, worstWeek: 11, perfect: 27, days: 64, topClass: "Spanish"}`.
  - `sparse()` has null `graph`, `mover` and `race`, and still has a pile and a type.
  - `tooFew()` gives `{eligible: false}`; 20 assignments with no final percent anywhere does too; 20 with one gives a story.
  - An unconfigured term and a semester without grades give `null`.
  - `falling()`: `graph.kind` is never "comeback" or "finish", `mover` is null, and no number in the story is negative.
- [ ] **Step 2: Run them.** Expected: fail, `buildStory is not a function`.
- [ ] **Step 3: Implement.** Types are an ordered array of `{id, fits(facts)}`, in the spec's order. "Led" counts ties, over weeks where at least 3 classes have a grade. `topClass` ties go to more graded work.
- [ ] **Step 4: Run them.** Expected: all pass.
- [ ] **Step 5: Commit** `Pick a semester type and build the whole Recap story`.

---

### Task 4: Loading, counting and the route

**Files:** Modify `server/dbHelpers.js`, `dbClient.js`, `routes.js`, `graderoom.js`, `npm_commands.js`, `dbTests.js`, `package.json`. Create `server/process_recap.js`.

**Interfaces**
- Consumes `buildStory`, `openSemesters`.
- Produces in `dbClient`: `getRecap(username, term, semester)`, `startRecapBuild()`, `buildRecap()`, `countRecapTypes(school, term, semester) -> {total, counts}`; the collection name `RECAP_BUILT_COLLECTION_NAME = 'recap_built'`, docs
  `{_id: "bellarmine:26-27S1", builtAt, total, counts}`; `GET /recap?term=&semester=`; and `_recap: [{term, semester}]` in `buildUserPayload()`.

- [ ] **Step 1: Write the failing tests** in `dbTests.js`:
  - `testRecapRules` calls `require("./recapTests").run(customAssert)`, so CI runs them.
  - `testRecap` adds two Bellarmine users, writes `full()`'s grades, alerts and visit days to one, archives the other with the same, sets `Date.now` past the drop as the old
    `testWrappedRanks` did (`git show 275527d:server/dbTests.js`), then checks: `getRecap` has `type.share` null before a build; after `buildRecap()` the doc is `{total: 2, counts: {comeback: 2}}`; share is still null under 50; with
    `total: 200, counts: {comeback: 24}` written in, share is 12; a second `buildRecap()` leaves `builtAt` alone; and neither user doc gained a key.
  - A class whose admin `classType` is "non-academic" isn't in the race.
- [ ] **Step 2: Run them.** `npm test`. Expected: `testRecap` fails, `db.getRecap is not a function`.
- [ ] **Step 3: Implement the database side.** Non-academic lookup: catalog type, overridden by the class doc's, as in the old `_getWrapped`. For the build, load a school's class types once. Go through `users_0` to `users_9` and the archive with cursors, not
  `getAllUsers()`, because these docs include grades and syncs. The forked file, its call on boot and hourly after, and the guard against two at once follow `process_wrapped.js` and `_startWrappedBuild` in the same old commit. Only dropped semesters without a doc are built.
- [ ] **Step 4: Implement the route and payload.** The route is `[isLoggedIn]`, sends the story as JSON, and answers 404 unless `openSemesters()` lists that semester for the signed-in user. `production` is `NODE_ENV === "production"`.
- [ ] **Step 5: Add two scripts.** `npm run recap_types`: prints each type's count and percent for every configured semester, then how many users with grades that semester are ineligible for having too few assignments and for having no final percent. It writes nothing. `npm run recap_seed`: refuses any database but `127.0.0.1`, then
  makes local accounts `recap_full`, `recap_sparse`, `recap_falling`, `recap_long` and `recap_few` from the fixtures.
- [ ] **Step 6: Run everything.** `npm test`. Expected: the last line has equal passed and run counts, exit 0. Then seed, start the server, sign in as `recap_full` and open `/recap?term=26-27&semester=S1`: the story JSON. Signed out: redirected. `semester=S3`: 404.
- [ ] **Step 7: Commit** `Serve each student's Recap and count types per school`.

---

### Task 5: The player, cover and pile

**Files:** Create `views/partials/user/recap_card.ejs`, `public/js/recap.js`, `public/js/recap_slides.js`, `public/css/recap.css`. Modify `views/partials/user/navbar.ejs`.

**Interfaces**
- Consumes `_recap` and `GET /recap`.
- Produces `showRecap(key?)` (global, in the shell); `Recap.play(story, stage, {semesters, onPick, colors})` and `Recap.stop()`; helpers `Recap.move`, `Recap.rise`, `Recap.slap`, `Recap.frames`, `Recap.after`, `Recap.fit(el, maxCqw, minCqw)`; and `RecapSlides`, an
  ordered array of `{id, cls, has(story), render(story, ctx) -> Element, enter(el, story, ctx), gate?}`. Later tasks only add entries to it.

- [ ] **Step 1: Shell and menu.** `#recapDisplay` is a `.blurred-login` whose stage also has the class `card` (`navbar.js` closes a card on any mousedown outside `.card`). More > Your Recap is `needs-online` and shows when `_recap` isn't empty. `showRecap()` loads the CSS, font and three
  scripts once (`recap_share.js` arrives in Task 8), fetches the story, then plays it. Loading shows the notebook cover with no label; a failed fetch says "Couldn't load your Recap. Try again later."; `eligible: false` says "Not enough this semester for a Recap. See you next time!".
- [ ] **Step 2: Player.** Port the mockup's `show()`, tap zones, progress bars and helpers, scoped to the stage, using container units. Bars count only slides whose `has()` is true. Add a close button top right that calls `closeForm("recapDisplay")`; closing by any route calls `Recap.stop()`, which clears timers, frames and animations. Arrow keys work only
  while `cardsDisplayed.at(-1) === "recapDisplay"`. Slides move under a live region that reads each slide's headline and line. Calm mode is `prefers-reduced-motion` or `!$("#reduceMotion").prop("disabled")`. Under 768px the stage fills `100dvh`, clear of `env(safe-area-inset-*)`.
- [ ] **Step 3: Cover.** The marble is one pre-rendered image drawn once to a canvas, not a live SVG filter: phones redraw the filter during the page turn. First name, or the line left out when null. The semester picker shows only with two or more.
- [ ] **Step 4: Pile.** Sheets split by `pile.classes`, at most 200, `aria-hidden`; the line reads "About {perWeek} a week, every week since {since}."
- [ ] **Step 5: Opening by itself.** Only the newest open semester, once per browser (`recapSeen:<username>:<term><semester>`, set when the story starts), 1.5s after load, if no card is open, the page isn't offline and the story is eligible.
- [ ] **Step 6: Check in the browser** at 375 x 667, 375 x 812 and 1280 x 800, with `recap_full`, `recap_long` and `recap_few`. Expected: opens by itself once; taps, arrows, Escape, Close and the phone back gesture work; closing mid-pile leaves no console errors; no slide text is clipped; reduce motion shows the finished pile at once. In the Network panel, no `recap*.js` loads before the first open.
- [ ] **Step 7: Commit** `Add the Recap player, cover and pile`.

---

### Task 6: Worst week, graph and big test

**Files:** Modify `public/js/recap_slides.js`, `public/css/recap.css`.

**Interfaces:** Consumes `story.week`, `story.graph`, `story.mover` and Task 5's helpers. Adds slides `week`, `graph`, `mover`.

- [ ] **Step 1: Worst week.** Notes carry the assignment's own name, two lines then "…", in the class color with black or white text, whichever contrasts more. "+n" is a last, plain note. The grid takes 5 to 7 columns. Headline: "The week of {Oct 12} tried to end you." Line: "{11} things due in {5} days. {Four} of them on {Friday}.", dropping the second sentence when the busiest day has 1.
- [ ] **Step 2: Graph.** The line comes from `points`, scaled to its own low and high with room for labels. Headline, line and stamp:

| kind | Headline | Line | Stamp |
|---|---|---|---|
| comeback | Then there was {class}. | Up {14.8} points in {nine} weeks. | Comeback |
| finish | {class} saved its best for last. | Up {change} points in the final four weeks. | Strong finish |
| run | You could not miss in {class}. | {run} perfect scores in a row. | Perfect run |
| steady | Nothing shook {class}. | It barely moved after September. | Rock solid |

  "run" draws a row of red-pen check marks instead of a line. "after September" is the month of the class's fifth week. Only comeback shows percentages.
- [ ] **Step 3: Big test.** As in the mockup, with real points. The headline says "This one did a lot of the lifting." and the line "It pulled {class} up {3.1} points on its own."
- [ ] **Step 4: Check in the browser** at the same sizes, with `recap_full`, `recap_long`, `recap_sparse` and `recap_falling`, and each graph kind by editing the response in the console (`Recap.play({...story, graph: {...}}, ...)`). Expected: `<img ...>` shows as text; the comeback label and stamp never overlap; sparse goes from the week, if any, to the type.
- [ ] **Step 5: Commit** `Add the worst week, comeback and big test to Recap`.

---

### Task 7: The race

**Files:** Modify `public/js/recap_slides.js`, `public/css/recap.css`.

**Interfaces:** Consumes `story.race`. Adds slide `race`, with `gate: true` until it finishes.

- [ ] **Step 1: Build it** from the mockup, 7 seconds long, with 3 to 8 lanes. A class with no grade yet waits at the start. Lane labels are the class name at up to two lines; runner tokens are its first two letters, and two alike use the first and third. A "Just race" button starts it without a guess.
- [ ] **Step 2: Result copy.** Headline "{class} took it.", or "Photo finish!" for a tie. Line: right guess "You called it."; wrong "You picked {class}."; no guess, nothing. Then, only if `passed`, "{winner} passed {passed} right at the end."
- [ ] **Step 3: Check in the browser** with 3, 5 and 8 lanes at 375 wide, a tie, a right and a wrong guess, "Just race", and reduce motion. Expected: you can't leave forward before the end but can go back or close; the winner always reaches the line first; leaving and returning resets it.
- [ ] **Step 4: Commit** `Add the class race to Recap`.

---

### Task 8: Type card and sharing

**Files:** Create `public/js/recap_share.js`. Modify `public/js/recap_slides.js`, `public/css/recap.css`.

**Interfaces:** Consumes `story.type`, `story.stats`. Adds slide `type`. Produces `RecapTypes: {[id]: {name, color, draw(ctx2d, w, h)}}`, used by both the card and the image, and `RecapShare.image(story) -> Promise<Blob>`, `RecapShare.share(story, button)`.

- [ ] **Step 1: The card.** Mockup layout. The drawing is a canvas filled by `draw`, so the card and the image can't drift apart:

| id | Name | Color | Drawing |
|---|---|---|---|
| comeback | The Comeback Kid | `#ffe14d` | red road that dips and climbs |
| finisher | The Strong Finisher | `#ff8f5a` | checkered tape breaking |
| perfect | The Perfect Score Machine | `#ff7ab8` | stack of red-circled 100s |
| frontrunner | The Front Runner | `#7fd4ff` | one runner token far ahead of the rest |
| streak | The Iron Streak | `#b8c0cc` | chain of calendar squares |
| steady | The Steady Hand | `#b5f06c` | one long, level pen line |
| juggler | The Juggler | `#c4a5ff` | class-colored balls in an arc |

  The foot reads "{share}% of students" ("Under 1% of students" at 0, left out when null). The back leaves out stats that are zero or null. The 100s are part of a drawing, not a grade.
- [ ] **Step 2: The image.** 1080 x 1920, built from `type`, `stats`, term and semester only, so `name`, `graph`, `mover` and `race` can't reach it. Bring over the share sheet, clipboard, Safari and cancelled-share handling from `shareWrappedImage()` in the old card (`git show 275527d:views/partials/user/wrapped_card.ejs`). File name `graderoom-recap.png`.
- [ ] **Step 3: Check in the browser.** All seven types at 375 and desktop; flip by tap and by keyboard; share on a phone, copy on desktop, download with the clipboard blocked; a long top class name. Expected: the saved image has no percent sign except the share of students, no letter grade and no name.
- [ ] **Step 4: Commit** `Add the Recap type card and share image`.

---

### Task 9: Docs and launch

**Files:** Modify `CLAUDE.md`, `CHANGELOG.md`, `server/recap.js`.

- [ ] **Step 1: Docs.** Replace CLAUDE.md's Recap paragraph with how the new one works: where the rules live, `start`/`end`/`drop`, that nothing is saved to user docs, and the two npm scripts. Add a beta changelog entry.
- [ ] **Step 2: Full pass.** `npm test` passes. Walk every seeded account from cover to card on a real phone, installed app included, then lose the connection mid-story. Expected: the story carries on.
- [ ] **Step 3: Commit** `Document Recap`.
- [ ] **Step 4 (owner): Tune the types.** The owner runs `npm run recap_types` against real data. No type should be over 30% or under 2%. Adjust `RULES` and its tests, then commit.
- [ ] **Step 5 (owner): Dates.** The owner gives Spring 2027's start, end and drop. Replace the provisional ones, Fall's drop included, before any production deploy in May.
