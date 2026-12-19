# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Graderoom is a grade visualization web app that automatically scrapes grades from Powerschool for high school students. It supports three schools: Bellarmine College Preparatory (BELL/BCP), BASIS Independent Silicon Valley (BISV), and Notre Dame High School (NDSJ).

## Setup & Running

**Prerequisites:** Python >= 3.6, Node.js >= 22, Redis, MongoDB

```bash
pip install -r requirements.txt
npm i
```

Create a `.env` file from `.env.example` with port, SECRET, the OCI Email Delivery SMTP host and credentials,
and the reCAPTCHA Enterprise site key, Cloud project ID and API key. The API key must not have a website (referrer)
restriction: the server calls `createAssessment` with no Referer, so restrict it by IP and to the reCAPTCHA Enterprise API.

**Start the server:**
```bash
# Start Redis first (port = server port + 383)
redis-server                        # port 6379 for stable
redis-server --port 6381            # port 6381 for beta

# Run server
node server/graderoom.js            # port 5996 (stable) or 5998 (beta)
```

Access at `localhost:<port>`. Default admin account: `admin` / `Pa5sw0rd`.

**Stable vs Beta** is determined solely by port number: 5996 = stable, anything else = beta. This affects which MongoDB database is used and which Redis port is connected.

## Testing

Tests run automatically on server startup in non-production mode (`NODE_ENV !== "production"`). If any test fails, the server exits. Tests are in `server/dbTests.js` using Node's built-in `assert` module.

`npm test` runs the same tests against local Mongo without starting the server. CI
(`.github/workflows/test.yml`) runs it on every PR and push to master.

```bash
npm run scrape_test   # Test web scraping
npm run email_test    # Test email sending
```

## Architecture

**Stack:** Express.js + EJS server-side rendering, MongoDB, Redis (sessions), Socket.io (real-time), Python (web scraping)

**Entry point:** `server/graderoom.js` — initializes Express, connects to MongoDB, sets up Redis sessions, runs tests (non-prod), then starts listening.

### Key Server Files

- `server/routes.js` — All Express route handlers (HTTP endpoints)
- `server/socket.js` — Socket.io event handlers (real-time grade sync, settings changes)
- `server/sockets.js` + `server/socketManager.js` — Socket.io setup and utilities
- `server/dbClient.js` — MongoDB abstraction layer; all database operations go through here
- `server/dbHelpers.js` — Database constants, schema versions, validation functions, utility helpers
- `server/enums.js` — Shared constants (schools, sync statuses, themes, class types)
- `server/middleware.js` — Express middleware (rate limiting by user tier, auth checks)
- `server/passport.js` — Passport.js local strategy configuration
- `server/scrape.js` — Node.js interface to the Python scraper
- `server/scrape.py` — Main Python web scraper (Powerschool login + grade extraction)
- `server/emailSender.js` — Email via OCI Email Delivery SMTP (`nodemailer`, port 587 STARTTLS) from the approved
  sender `no-reply@graderoom.me`, DKIM-signed for `graderoom.me`. Templates use inline styles only, and links need
  real `https://` URLs or Outlook strips them. Each email sets `List-Unsubscribe` to `/unsubscribe` (a no-op route in
  `routes.js`); without an HTTPS one there, OCI adds its own, which puts the recipient on the tenancy suppression list

### Database Structure

MongoDB with four logical databases:
- **stable** / **beta** — Per-environment user data (selected by port)
- **test** — Used by `dbTests.js` during startup
- **common** — Shared across environments (course catalog, etc.)

Schema versions are tracked (`dbUserVersion`, `dbClassVersion` in `dbHelpers.js`). On startup, `mongo.updateAllUsers()` and `mongo.updateAllClasses()` run migrations to bring documents up to the current version. After that, any `appearance` key not
in `appearanceKeys` (`dbHelpers.js`: the keys of `appearanceDefaults`, plus `blurEffects`) is
unset, so a new appearance setting has to be added to one of those or it is wiped on the next boot.

`/charts` data is rebuilt once a day by `server/process_chart_data.js` (forked from `getChartData()`).
Active Users counts users per day with a `visitDays` entry (added by `recordVisit()` whenever
`buildUserPayload()` runs: the grades page and the app payload), a login or a sync, since either
means a visit. Weekly and Monthly Active count distinct users over the trailing 7 and 30 days, and
`schoolActiveData` splits Monthly Active by school (BASIS left out). Days through `visitsTrackedFrom`
(`dbHelpers.js`, the day v8.3.2 shipped visit tracking) are only that lower bound, as is any window reaching
back into them; the page draws those dashed as inferred. Users by graduation year is drawn on the days in
Active Users. A chart doc without one of these series is backfilled from all history on the next rebuild.

### Request Flow

Two parallel communication paths:
1. **HTTP:** Browser → Express routes (`routes.js`) → `dbClient.js` → MongoDB → EJS-rendered response
2. **Socket.io:** Browser → Socket events (`socket.js`) → `dbClient.js` → MongoDB → Socket emit back

Grade syncing uses the Socket.io path. For Bellarmine, a browser extension on the client scrapes Powerschool and sends grade data to the server via socket. For other schools, the server spawns the Python scraper directly.

NDSJ's PowerSchool returns a year-long class's whole year and lists both semesters all year, so both scrapers
(`scrape.py` and the extension's `scraper.js`, keep them in step) decide the semester by date: S1 runs through the last
day on its home page's S1 links (`ndsj_s1_end()` / `ndsjS1End()`), and S2 keeps only work due after it. A semester's first
sync also fetches past years, this year included, so that gets the same split.
NDSJ's past grades page marks class rows `align="left"` (Bellarmine's use `table-element-text-align-start`) and has a
section per progress report (R1, R2, R4, R5) between S1 and S2, so the past-years parsers take rows only under S headers.
The past-years sync runs on a user's first sync, a semester change, or when `historyVersions` (`dbHelpers.js`) has a
higher number for their school than their `historyVersion`. Raise it after fixing a school's past-years parsing.

Bellarmine has no sync card. Its sync UI is `#syncControl`, a chip first in the navbar row
(left of More), driven by `public/js/sync_control.js`. Whether a user syncs this way is `usesExtension()`
(`dbHelpers.js`, rendered as `extensionSync`; every "uses the extension" check goes through it, not the school).
From extension 1.8.0 every PowerSchool host is an optional host permission, Bellarmine's included (an update keeps a
grant the user already gave): `get-version` reports `access` per school, and without it the chip shows `access`, whose
click has the extension open its `grant.html` tab in the page's theme colors. Each school's login scripts
(`LOGIN_SCRIPTS` in the extension's `scraper.js`) are registered at runtime with `scripting.registerContentScripts`
once access is granted, since static `content_scripts` matches would make the host required.
Experiments are opt-in (`betaFeatures.active`, reset to off for every stable account in user version 46): joining
turns every Experiment on, and boot turns new ones on for anyone in Experiments.

- States set `data-state`: `waiting`, `ready`, `syncing`, `login`, `awaiting`, `install`,
  `installed`, `reload`, `unsupported`, `error`, `unchanged`, `offline`. `offline` (`syncOffline()`: the
  `offline` class on `<html>`, see PWA below) is drawn over `syncState` without changing it, so whatever
  state was there comes back on reconnect; it blocks clicks and `initSync()`. Clickable: `ready`, `login`, `awaiting`,
  `install`, `reload`, `error`. `STICKY_STATES` is a separate list of states that hold until
  something resolves them — `syncControl(null)` will not clear one, `syncReset()` will.
- `--progress` (registered) fills the interior left to right during a sync, from the extension's
  `status` messages via `syncStatus()`; those messages are also the sub-line. The wait until the
  next sync is text only.
- `fitSyncControl()` pins an explicit px width so it can animate, and refits once per state, so
  status messages ellipsize rather than resize the chip. The nav row is `justify-content: end`,
  so the chip grows leftward and the buttons after it do not move.
- `.updateGradesMessage` is a last-synced + change-count readout only; `setupLastUpdated()` in
  `sync_grades_card.js` is its sole writer for Bellarmine. `syncMessage()` / `syncFailed()` in
  `authorized_index.js` route status and failures to the chip. Other schools keep the old pill
  behaviour through the same two helpers.
- After the store opens, `watchForInstall()` polls for the extension and syncs on its own once
  it appears. Firefox cannot detect it without a page load, so it gets the `reload` state.
- Auto-sync is attempted after every `info-initialstatus` via `maybeAutoSync()`, gated on
  `autoSyncDue()`. While the page stays open, `scheduleSyncTick()` also calls `autoSync()` once
  it's due (extension 1.7.3+, which shares one scrape between tabs). Every open tab may upload; the
  server runs one at a time (see `oneAtATime` below) and the rest share its result. Extension 1.7.0+ reports a
  PowerSchool login from a content script on `powerschool.bcp.org/guardian/*` over the existing
  external port; a `.closed` poll on the login popup is the fallback.
- The login popup opens `powerschool.bcp.org/public/#graderoom`, and extension 1.7.4+ hops from there
  to `student/idp`. BCP's human check on adfs.bcp.org fails when sign-in starts cross-site from
  Graderoom, so never link to `student/idp` directly.
- Sessions are rolling: `sessionIdlePeriod` (8h) of inactivity, or `sessionRememberPeriod` (30d) with
  the login page's Stay signed in box. The extension holds the PowerSchool credentials, not the server.

### Frontend

No build pipeline. EJS templates in `views/` with inline JavaScript. Static assets served from `public/`.
Embed data in a page with `<%- json(x) %>` (`app.locals.json` in `graderoom.js`), never `<%- JSON.stringify(x) %>`:
synced strings (assignment, class and teacher names) aren't escaped anywhere else, and a `</script>` in one would run.

- `views/user/` — Authenticated pages (grades dashboard, settings)
- `views/viewer/` — Public/login pages
- `views/admin/` — Admin panel
- `views/partials/` — Reusable EJS components
- `views/partials/final_grade_calculator.ejs` is the calculator on both `/finalgradecalculator` pages. The logged-in
  page passes its class names and fills the inputs from the class picked.
- Settings (`views/partials/user/settings_card.ejs`) tabs are opened by index with `openTab(n)`:
  0 Donate, 1 Appearance, 2 Grades, 3 Account, 4 Help, 5 About, 6 Experiments. The navbar,
  keyboard shortcuts (`authorized_index.js`), `sync_grades_card.ejs` and links inside Settings use
  these numbers, so moving a tab means updating them. The navbar's Settings word and the S key call
  `showCard()` alone, which reopens `currentSettingsTab`; the tab menu opens on hover.

**PWA:** `views/partials/pwa_head.ejs` (manifest, iOS tags, a `theme-color` that follows `--clr-bg`, and the
service worker registration) goes in the head of the grades, login, calculator and charts pages. On beta,
`graderoom.js` serves the manifest with the name Graderoom Beta, and the iOS title follows `_beta`. `public/sw.js`
is served at `/sw.js` and is network first for everything, so nothing is stale online. It saves the grades page
when the server marks it `X-Offline-Grades` (latest term only) plus every `/public/`, socket.io client, theme
background and CDN file it loads, and serves those only when the network fails, with a banner and the save time.
Only requests from that page's client (`resultingClientId`) are kept, in `assets:<client id>`; once the page posts
`loaded`, the previous page's set is deleted. The saved page and its assets are deleted on `/logout` and whenever `/` comes back as the login page. The final grade calculator (either version) and its assets are saved the same way
in the `calculator` cache on each visit, once the worker controls the page. Other pages fall back to
`public/offline.html`; bump `OFFLINE_CACHE` when that page changes. `pwa_head.ejs` puts `offline` on `<html>` on the saved copy
(`window.__savedAt`, injected by `sw.js`), with no network (`navigator.onLine`), once the socket has been down 5s
(`socketConnection()`, called from `authorized_index.js`), or as soon as a request gets no answer
(`serverUnreachable()`, cleared by a 3s `HEAD /sw.js` probe), since a network doesn't mean the server is reachable. It
fires `connectionchange` on `window` when that flips; listen for that, not `online`/`offline`. A saved copy reloads
when the socket connects. `offline` hides every `.needs-online` element, shows `#offlineBanner`, and makes
`showCard()` refuse the cards in `ONLINE_CARDS` (`navbar.js`). One already open stays open: Feedback, Sync and Discord get a
"You're offline" overlay (`pwa_head.ejs`) with Close still usable, and the Changelog keeps the versions already opened
readable (others say they'll load on reconnect). Settings stays usable:
`changeSetting()` with the socket down calls `revertSetting()`, which puts back `savedSettings` (the last values the
server confirmed). A refused change does the same: `fail-settings-change` carries only the setting's `key` and message. In auto and system mode
the page fetches both themes' stylesheets (and background CSS) on load so the saved copy can switch offline. Mark new server-dependent controls `needs-online`.
Hypothetical assignments and weight edits still work offline and are saved later: their POST handlers apply locally when `unanswered(xhr)` (status 0: refused, no network, or past the 10s
`$.ajaxSetup` timeout), which also calls `serverUnreachable()`, so an edit in the 5s before the socket notices
still shows (`addedAssignmentsSaved()` for added assignments). An error status still changes nothing. Each of
those POSTs (`PENDING_URLS`) carries a class's whole state, so an `ajaxComplete` handler keeps the latest unanswered
one per class in localStorage (`pendingEdits:<username>`, so a refresh or restart doesn't lose it) and `sendPending()`
resends them, one at a time, on every socket connect and whenever `connectionchange` goes online. Each page load,
the saved copy included, applies them to its data before drawing, so they show through a refresh. So no edit overwrites one made elsewhere since, the server stamps each class
on every write (`editsAt.<term>.<semester>.<md5 of class name>`, `stampEdit()` in `dbClient.js`, sent back as
`X-Edited-At` and rendered as `editsAt`). Every edit sends the stamp its page knew as `editedAt` (an `$.ajaxPrefilter`;
a queued one keeps the stamp from when it was made); if the class's stamp has changed and the stored assignments differ
from the edit (so one that timed out but saved isn't refused), the route answers 409, and the page drops the edit and
shows `#editConflictBanner`. After a save the route also emits `edits-changed` to the user's room (the page that sent it
is skipped by its `X-Page-Id`). Other pages on that term apply added or edited assignments and the new stamp in place,
unless they have unsaved edits in that class or it was a weights change, which get the banner instead.
The save checkmarks post to the same routes, so they're queued the same way. Below 1100px the info
column, the assignment popup and the row tools are hidden. A long-press or right-click on a row opens `#rowMenu`
(`authorized_index.js`): Exclude, Revert, Delete and Save, which click the row's own hidden controls (scores are edited
in the row itself). A row's name cell gets an amber bar while its Save check is enabled (unsaved changes) and a
`--clr-text-2` bar while only Revert is (saved changes).
A live page never reloads on reconnect. `info-initialstatus` (sent on every socket connect, `sockets.js`) carries
`lastSynced`; if it's newer than the page's last `alerts.lastUpdated`, `#newGradesBanner` offers a refresh, so a
sync missed during an outage doesn't cost edits made meanwhile (the leave-page prompt still guards those). It also
carries `buildId` (the commit hash, `server/graderoom.js`); one that differs from the page's turns the same banner into
"Graderoom was updated", since a deploy restarts the server and every open page reconnects. On phones,
`showPage()` pushes a history entry when a class opens, so the back gesture returns to the overview; `showCard()` and
`blockClicks()` (Add Assignment, notifications; the GPA and term switcher hovers pass `false`) push one more, so it
closes the top card or popup first. In the installed app the login page checks
Stay signed in by default.

**Recap** (Bellarmine only; "wrapped" in code, renamed since Spotify registered WRAPPED) is
`views/partials/user/wrapped_card.ejs`, opened from More > Your Recap and
shown once on its own (localStorage `wrappedSeen:<username>:<term><semester>`). The first open is a guess-each-stat
quiz; `wrappedQuiz:...` holds the score and skips it after. Each semester is an entry in `wrappedSemesters` with its
`start` and `drop` date, and opens at its `drop` on stable and beta alike. `wrappedOpen()` (`routes.js`)
lists the open ones the user has grades in, newest first in a picker in the card; More > Your Recap shows whenever that
list isn't empty and opens on the semester being viewed, or the newest if that one has no Recap. The card fetches `GET /wrapped?term=&semester=` only when that semester is opened, plus once on load
for the newest configured semester (the only one that pops up on its own) while it's unseen. Older ones (back to
Spring 2020, with dates taken from when each semester's assignments start and stop) are there to browse. Days active is exact back to
2020: sessions were a fixed 4 hours until Aug 31, 2026, so every visiting day has a login; after that the extension
synced on load until `visitDays` began. Quiz and seen state are per semester. Grades come from that semester,
but usage counts from `start` through the day before `drop`; the drop day itself, when the popup records a visit, doesn't count. Active days merge `visitDays`, sync times (`alerts.lastUpdated`, not `updatedGradeHistory`, which only logs
past-year history syncs) and `loggedIn`, since
syncs uploaded on every due auto-sync before visit tracking began. `ranks` (`{place, tied}` each) places total days
and longest run of days against every Bellarmine user active in that window ("#12", ties sharing the
higher place, with a tie chip), sent only for the top half. The top class is the highest overall percent among classes
with graded work that aren't non-academic, ties going to more graded assignments. `/wrapped` answers
`{enough: false, minDays}` below `wrappedMinDays` active days or with no top class, and 404s with no grades that
semester. It also sends `prev`, the closest earlier semester with enough data, for the "vs" deltas. Usage is built
once per semester, like charts: `startWrappedBuild()` (`dbClient.js`) forks `process_wrapped.js` on server start, hourly,
and when `/wrapped` asks for an unbuilt semester. `buildWrapped()` takes every Bellarmine user, active and archived,
writes each one's `accountCreated`, `daysActive`, `longestStreak` and `ranks` to `wrapped.<term><semester>` on their
doc, and marks the semester in `wrapped_built`. It never runs again for that semester. `getWrapped()` reads the saved
entry (none in a built semester means no activity); before the build it returns nothing. `computeWrapped()` uses the
entry as is. Grade stats (perfect scores, top class, quiz classes) are recomputed on every
request, so a grade PowerSchool changes later still shows. Member since is `loggedIn[0]`, except before
`loginsTrackedFrom` (Apr 2 2020), when `loggedIn` held only the last login or sync: those show "Before Apr 2020".
No grade (percent or letter) is sent or shown.

**Site effects** (winter snow, Christmas lights) live in `views/partials/site_effects.ejs`. Snow is
CSS, not a canvas loop: `makeSnow()` builds one `<i>` per flake (fall, `translateY`) wrapping a `<b>`
(sway, `translateX`), each with its own random duration and negative delay, so the compositor animates
them and a busy main thread (scrolling) can't drop their frames. They keep running when the window
loses focus (browsers throttle hidden tabs themselves), the reduce motion setting and `prefers-reduced-motion` hide them, and a resize rebuilds them. Stats for Nerds
(`showFps`) shows viewport, flake and light counts; nothing on the page measures frame rate. Effects are disabled outright on mobile: `renderWithConstants()`
sets `_mobile` from `deviceOf(req)` (`server/middleware.js`), which reads the `Sec-CH-UA-Mobile`
client hint or the User-Agent, never the viewport width. The page also treats a `(pointer: coarse)`
device as mobile, which catches iPads and phones that ask for the desktop site.

**CSS architecture:** Component-based files in `public/css/` with theme-specific variable overrides in `public/css/themes/<theme>/index.css`. Themes only contain CSS custom property definitions (`:root {}` variable blocks); all structural CSS lives in the component files.

**CSS file load order** (theme file loads first via server-side EJS `id="pageStyle"` link):

1. Theme file (`themes/<theme>/index.css`) — `:root {}` variable definitions only
2. `base.css` — keyframes, scrollbar, html/body, loading spinners, utility classes
3. `nav.css` — navbar, classLinks, dropdown, secondary nav
4. `forms.css` — buttons, form inputs, selects, sliders, range pickers
5. `tables.css` — tables, class tables, toolTab, weights, GPA details
6. `notifications.css` — notification panel, cards, pinned/dismissed
7. `layout.css` — term switcher, GPA container, backToHome, mobile grid
8. `components.css` — cards, tabs, charts, changelog, popups, add-assignment, grade-changes, donation, premium labels
9. `responsive.css` — `@media` breakpoint rules

Additional CSS: `blur.css`, `responsive_blur.css`, `theme_backgrounds.css`, `fade.css`, `reduce_motion.css`, seasonal files (`april_fools.css`, `christmas_lights.css`).

**CSS variable convention:** All theme variables use `--clr-*` prefix (e.g., `--clr-bg`, `--clr-surface`, `--clr-text`, `--clr-btn`). Image URLs use `--img-*`, decorations use `--deco-*`. New component CSS must use these variables — never hard-code colors that differ between themes.

### User Tiers & Rate Limiting

Users are free or Premium (`donoAttributes()`: $5+ received, `minPremiumAmount`). Plus ($3) and Donor (any amount)
were removed in Dec 2026 and their perks made free (custom class colors, other teachers' user counts, the Plus themes
and backgrounds). The Discord bot (graderoomba) reads only `donoData.premium` from the internal API. Tiers affect:
- Rate limits (60/200 req/min), keyed by username, or 300/min by `req.ip` when logged out (a school's Wi-Fi shares one IP) (`trust proxy` is 1 for nginx,
  and in production Node listens on 127.0.0.1 so only nginx reaches it). `/public/` files, `/theme/` stylesheets, `/sw.js`, `/apple-touch-icon.png`, `/robots.txt` and `/favicon.ico` don't count; routes
  that load the user from the session do. `/login` and `/forgot_password` also get `authRateLimit` (10 per 15 min per
  IP and username or email, so a school's shared IP doesn't lock students out, and 300 per 15 min per IP), and a reset email goes out at most once per account every 5 minutes
- The minimum sync interval is 15 min for every tier (`minSyncPeriod()`), the only thing the server
  gates on (`nextSyncAllowed()` / `nextSyncWhen()` in `dbHelpers.js`). It used to be 4h/2h/1h/15min
  by tier; since unchanged checks stopped uploading, ~97% of uploads came 4h+ apart anyway.
- `syncPeriod` (Settings > Grades, default 4h) is the user's
  auto-sync preference. `effectiveSyncPeriod()` = `max(minimum, syncPeriod)`, rendered as
  `syncInterval`; the minimum is rendered as `syncMinInterval`. The chip is clickable on
  `syncMinInterval`; its sub-line reads `syncMinInterval` while waiting ("Auto in 15m" when an
  auto-sync fires at the end of it, "Available in 15m" otherwise) and `syncInterval` once
  clickable ("Auto in 4h").
- `sync-limit` calls `syncBlocked(timestamp)`, pinning the chip to the server's deadline.
- Bellarmine never uploads an unchanged scrape. `syncPresent()` compares it with `syncedGrades`,
  `{term, semester, grades}` of the latest stored term, over the fields `processClasses()` keeps
  (`CLASS_KEYS` / `GRADE_KEYS` in `sync_control.js`; add new fields there too). The server renders
  it as `_syncedGrades` with `grades: null` when the latest term is the one being viewed, and the
  page fills in its unfiltered `data`. `sync-success` replaces it with the stored copy.
- `get-present` also sends `syncedGrades` as `classData`/`termData`. When PowerSchool is locked (Grade History says
  final grades are disabled), the extension's `getLocked()` reuses their `student_id`/`section_id` if the term
  matches, since between semesters (mid Dec) BCP is on an empty S2 and no page lists S1's sections. Without them
  the extension returns "No class data.", which the chip shows as "No classes yet".
- A match skips the upload, so no sync is spent, and writes `syncLastChecked:<username>` to
  localStorage. Auto-sync and "Auto in" count from it as well as from the last upload. For
  `CHECK_COOLDOWN` (60s) the chip shows `unchanged` ("Up to date", its own color, a fill that
  drains over the cooldown) and `nextAllowedAt()` blocks manual syncs. Other tabs follow via the
  `storage` event. The server still counts every upload.
- `oneAtATime()` in `socket.js` runs one `start-update-from-user` and one
  `start-update-history-from-user` per user at a time, in memory, so it only holds within one
  server process. A tab turned away gets nothing back; the running upload's result goes to the
  whole room.
- `syncPeriod` must be in the `deserializeUser` projection in `passport.js` to reach a render.
- Theme access:
  - **Free:** dark, light, oled-dark, tokyo-night, midnight-blue, forest, rose, solarized-light, terminal (any theme not in
    `premium`)
  - **Premium:** nord, dracula, monokai, gruvbox, cyberpunk, catppuccin-latte, sunset, one-light, github-light, ayu-light,
    evergreen, candy-cane
  - **Promo:** themes in `_promoThemes` (`enums.js`) are free for everyone until `_promoUntil`. `names.premium` and
    `names.promo` are getters, so every tier check, the picker ("free through ...") and the render fallback follow
    the date on their own; after it a non-Premium user on one falls back to Graderoom Light/Dark
- Background access:
  - **Free:** default, winter-logo (labeled Logo Gradient), aurora, blueprint
  - **Premium:** nebula, hologlass, christmas, winter
  - **Promo:** `_promoBackgrounds` work like the promo themes. Christmas and winter mix fixed colors into the theme's
    `--clr-*` variables, so they have no per-theme file and `/theme/background.css` sends empty CSS for them. The
    logged-out page's daily rotation only includes the `seasonal` backgrounds while their promo runs
  - **Hologlass** also turns the page to glass: while it's the background, `theme_backgrounds.css` swaps
    `--clr-surface`, `-alt` and `-deep` for the theme's translucent `--clr-*-glass` values (set in each theme's
    `hologlass.css`) and blurs behind the main surfaces. The Blur effects toggle shows on and locked meanwhile
- A NEW pill (`newBadge` in `dbHelpers.js`) shows on Settings and the Appearance tab while the promo runs, until the
  user opens Appearance once (`openTab(1)` posts `/seenBadge`, saved to `seenBadges` on their doc, which is in the
  `deserializeUser` projection). For the next one, change the id. The Settings menu's Appearance item gets the pill too,
  and the theme/background headings get one for that page view. Picker items in `names.fresh` read "(new)"; for
  non-Premium accounts, promo items add "free through ..."
- On desktop (768px+) the light theme, dark theme and background pickers are tile grids (`themeGrid()` and
  `backgroundGrid()` in `settings_card.ejs`), everything shown with its PREMIUM pill (promo items show
  PREMIUM, their tier after the promo) and NEW. Locked tiles get a lock over a light veil and
  do nothing (`aria-disabled`, not `disabled`: base.css gives disabled buttons an `!important` background). Theme tile
  colors come from each theme's `index.css` at startup (`Constants.themes.swatches`). Background tiles are
  `.bg-preview` elements drawn by `theme_backgrounds.css` itself (its rules target `:is(#theme-background,
  .bg-preview)`, held still), tinted by `/theme/background-previews.css?theme=` (tier-checked like `/theme/background.css`), which serves all of a theme's
  background variable files at once (each only sets its own `--bg-<name>-*`). So a new theme or background needs
  nothing extra. The hidden `<select>` stays the source of truth: `pickTheme()` sets it and fires its `change`.
  Phones keep the dropdowns

Each theme has background-specific CSS overrides in `public/css/themes/<theme>/backgrounds/<background>.css`.

## Conventions

- On Windows, use `python` not `python3`.
- School identifiers use multiple formats: enum keys (`BELL`, `BISV`, `NDSJ`), internal values (`bellarmine`, `basis`, `ndsj`), and abbreviations (`BCP`, `BISV`, `NDSJ`). Mapping is in `server/enums.js`.
- The `isBetaServer` flag (derived from port) controls environment-specific behavior throughout the codebase.
