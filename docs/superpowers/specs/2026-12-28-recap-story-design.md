# Recap story: design

Status: approved by the owner on 2026-12-28. Mockup: `2026-12-28-recap-story-mockup.html`, next to this file (open it in a browser; made-up data).

"Decided" means the project owner said it or approved it in the mockup. "Call" means the author chose it, and it is
open to change.

## Why

The first Recap (added in Stable 9.0.0, removed in 9.1.4) was "just boring and unengaging" (owner). It was a quiz about how
much you used Graderoom, ending in a grid of tiles. The new one tells the story of the student's own semester, with
surprise, motion, and an ending worth sending to a friend.

**Goals**
- Something in every story the student didn't already know.
- Every slide looks and moves differently.
- Students finish it, and some share the card.

**Non-goals**
- Comparing students by name, or a leaderboard.
- Usage stats as the main content.
- A new sync, extension change or data collection.

**Failure even if it works**
- It feels like a slideshow of stat tiles.
- It makes a student with a rough semester feel worse.
- A shared image reveals a grade.
- It states something that didn't happen.

## Approaches

| Way | Trade-off |
|---|---|
| **Story (picked by the owner)** | Full-screen slides to tap through. Most room for surprise, and slides can be skipped when data is missing. Depends on polish. |
| Card pack | Flip about five collectible cards. Quick and tactile, but still separate stats. |
| Replay | One 30-second animation of the semester. Most original, but empty for anyone who rarely synced and hard to share. |

The story takes the race from the replay and the foil card from the card pack.

For the data (call): work each story out **when it is opened**, from what is already on the user's doc. The alternative,
saving every user's story in advance as the old Recap did, writes to every user doc and goes stale when a grade is
corrected. Only the school-wide share of each type is saved in advance, since that needs every user.

## The story

Decided: the school-supplies look, the seven slides, their order and the tone, as in the mockup. The mockup is the reference
for look and motion. Its code is throwaway.

Tap the right 70% to go on, the left 30% to go back; arrow keys work too. No auto-advance (call). Progress bars
on top count only the slides this student gets. A close button sits at the top right (missing from the mockup).

Definitions:
- **Listed**: every assignment in the semester's stored classes.
- **Graded**: has a score, more than 0 points possible, and isn't excluded.
- **Class grade history**: the class's overall percent after each sync, see Data.
- **Weeks**: Monday to Sunday, from the semester's `start` to its last listed due date.
- Classes typed non-academic are left out of slides 4 to 7. They still count in slides 2 and 3.

| # | Slide | Shows | Left out when |
|---|---|---|---|
| 1 | Cover | Notebook with the semester and first name. Swings open. | never |
| 2 | The pile | Count of listed assignments, one falling sheet each in its class color, and the weekly average. Draw at most 200 sheets; the number is always exact. | never |
| 3 | The worst week | The week with the most listed assignments due, on a calendar. Each note has the assignment's own name, cut to two lines with "…", in its class color (decided). More than 4 in a day shows "+n". Ties go to the later week. | its most is under 5 |
| 4 | The comeback | The class with the biggest rise from its lowest point to its final grade, drawn as a pen line, with both percentages. | no option below fits |
| 5 | The one that did it | The assignment a final grade would miss most, with its score circled. | no clear one of at least 0.5 points |
| 6 | The race | Guess the top class, then the classes race week by week. Final percentages show at the end. | under 3 classes with grade history over 6 weeks or more |
| 7 | Your type | Foil card with the type and its share of students. Flips to the stats. | never |

**Slide 4** uses the first of these that fits:
1. Comeback: a rise of 5 points or more, with the low at least 3 weeks after `start` and 2 weeks before the end, and the class at least
   2 points higher at some time before the low (otherwise it is only a climb).
2. Strong finish: a class up 2 points or more over its last 4 weeks.
3. Perfect run: 5 or more perfect scores in a row in one class, by due date.
4. Steadiest class: a class that stayed within 3 points after its fourth week.

Options 2 and 4 need a final grade of 80% or more; praising a steady 62% would read as a joke. Options 2 to 4 need their own headline and drawing in the same graph-paper style.

**Slide 5** compares each class's final grade with what it would be without each assignment, and names the one that costs the most
(owner's point: by how far the grade moved that day, an early homework beats a big test). It needs weights that reproduce the class's final. If it is in the slide 4
class, the copy continues that story; otherwise it stands alone.

**Weeks nobody saw.** A grade holds from one sync to the next when drawn, but only weeks with a sync count as evidence: for steady
classes, a strong finish, the race, who led it and who passed whom.

**Slide 6** goes by highest final percent. A tie to the displayed decimal is a photo finish, and either guess is right.
At most 8 lanes, keeping the highest finals. "Passed X at the end" is said only if the lead changed in the last 3 weeks. The stats on the card name one top class, so there a tie goes to
the one with more graded work. Skipping the guess is allowed: a small "Just race" button starts it without one.

**Tone.** Jokes are about the workload, never the student. The copy never comments on a falling grade, a missing or late
assignment, or a low final grade. The race does show every final percent, as plain numbers. The only low point called out is in
a comeback, where it is the setup.

## Types

The first rule that fits wins. Thresholds are starting points (call): before launch, run the build against real data
and adjust until no type holds more than about 30% of students and none is under 2%.

| Type | Rule |
|---|---|
| The Comeback Kid | slide 4 shows a comeback |
| The Strong Finisher | the average of class grades rose 1.5 points or more over the last 4 weeks |
| The Perfect Score Machine | 10 or more perfect scores, and at least 30% of graded work |
| The Front Runner | one class led the race for at least 80% of its weeks |
| The Iron Streak | 14 or more days in a row on Graderoom |
| The Steady Hand | every class stayed within 3 points after its fourth week |
| The Juggler | everyone else: the most classes and assignments going at once, true of any student |

Each type has its own card color and drawing. The back lists listed assignments, most due in one week, perfect scores, days on
Graderoom and top class, leaving out any that is zero.

**Share of students** ("12% of students") counts the eligible students at the same school that semester. It is hidden
under 50 of them, or before the build has run.

## Sharing

One 1080 x 1920 PNG drawn on a canvas: the card front, the stats, the semester and graderoom.me. **No percent or letter
grade, and no name** (call: these are minors' images, and whoever posts it is already known). Phones get the share sheet; computers copy it to
the clipboard, or download it if that fails. The old Recap's sharing code handled Safari and cancelled shares and can be reused.

## When and who

- **Bellarmine only at launch** (call, as before). Semester dates are listed per school, so Notre Dame can be added later by adding dates.
  BASIS uses trimesters and is out of scope.
- **Launches in May 2027** with Spring 2027, as the changelog promises. Fall 2026 is there to browse too, since the old Recap was
  removed before that one opened (call). Older semesters are not included.
- Each semester has a `start`, an `end` (days and syncs count up to it) and a `drop` (when it opens, on stable and beta alike). Fall 2026
  runs Aug 13 to Dec 28, 2026, and drops with Spring 2027, so deploying early shows nobody anything.
  Spring 2027's dates come from the owner when the school calendar is settled.
- **Eligible**: at least 20 listed assignments and one class with a final percent. Others with grades that semester see a short
  "not enough this semester" message instead.
- More > Your Recap opens it. The newest one also opens by itself once per browser, for eligible students, when no other card is
  open. A picker on the cover switches semester if there is more than one.
- It is called Recap everywhere. "Wrapped" is Spotify's registered name, so it isn't used in copy, or in new code.

## Data

Everything comes from fields that already exist:
- `grades.<term>.<semester>`: classes and assignments as the school reported them. Added assignments and edited scores
  are ignored. Saved weights are used only for locked grades, below.
- `alerts.lastUpdated[]`: one entry per sync, with `timestamp` and `changeData` (`added` psaids; `modified` old copies;
  `overall`, the class values **before** that sync).
- `visitDays`, `loggedIn` and sync times for days on Graderoom, merged as the old `wrappedActiveDays()` did, from `start` up to `end`.

**Class grade history** is rebuilt backwards: start from the stored final percent, walk the semester's syncs newest to
oldest, and at each entry with an old `overall_percent` for the class, that is its grade before the sync. A week takes its last known
value and holds it until the next. A `false` percent means no grade yet and starts the line there.

Traps:
- Entries don't store a term. Go by whose assignments a sync touches, since another semester can have a class of the same
  name; one that touches none belongs with the one before it.
- Syncs made while PowerSchool is locked (`ps_locked`) have assignments but no percent. Work it out from the assignments and the student's saved
  weights, as the grades page does (decided by the owner: it is accurate as long as the weights are). If those weights don't reproduce a percent PowerSchool did
  give, leave the locked stretch out (call), so wrong weights can't invent a comeback. A final grade that is still locked works the same way.
- Work entered after `end` is in the stored grades and the final. The walk goes back through those syncs too, so it is never credited to an earlier day.
- Someone who syncs rarely has few points. The rules above then drop slides 4 to 6 and leave a shorter, still true story.
- Past-year history syncs don't go through `alerts.lastUpdated`.

## How it fits the code

- `server/recap.js` (new): pure functions from a user doc and semester to the story, or `null`. All rules and thresholds
  live here. Semester dates are here too.
- `GET /recap?term=&semester=`: the signed-in user's story only, and 404 before `drop` or for another school. It sends finished slide data, not raw
  history.
- `server/process_recap.js` (new), forked like `process_chart_data.js` on server start and hourly: for each dropped semester without
  one, counts types across active and archived users into one `recap_built` doc. It writes nothing to user docs.
- `public/js/recap.js` and `public/css/recap.css` (new), fetched the first time a story opens, so the grades page doesn't get heavier. No new library.
- The old `wrapped.*` entries and `wrapped_built` stay untouched.

Constraints:
- Fixed slide colors, the same in every theme, so they are allowed outside the `--clr-*` variables. Class colors come from the user's settings.
- Class, teacher and assignment names are untrusted: set them as text, never as HTML. Long names must fit (test "AP United States History and Government").
- Phone first: full screen under 768px, a centered 9:16 stage above. Back closes the story, through `showCard()`.
- Mark the menu item `needs-online`. If the connection drops mid-story, it keeps going, since all its data is loaded.
- The reduce motion setting and `prefers-reduced-motion` show each slide's end state at once.
- Slides use real buttons, each slide's text is announced to screen readers, and the falling sheets are hidden from them.
- Animate only `transform` and `opacity`, apart from the drawn lines and the foil.

## Testing

In `dbTests.js`, with built user docs: grade history rebuilt correctly, including a locked sync and a semester change; each
slide's rule at its threshold and just under; work entered after `end`; weeks without a sync; ties; each type;
eligibility; no copy about a falling or low grade; `/recap` before `drop` and for another school. In a browser: every
slide at 375 x 667, 375 x 812 and desktop, reduced motion, long names, and the shared image checked for grades.

## Left to the builder

Copy for the alternate slides and each type's drawing, in the mockup's voice; timings; how the loading state looks.
