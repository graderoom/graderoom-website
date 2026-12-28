// Recap's rules. Pure functions of a user doc, so they run without a database.
const {Schools} = require("./enums");

const date = (y, m, d) => new Date(y, m - 1, d).getTime();

// Days and syncs count from start up to end; the story opens at drop.
// Spring's dates and both drops are provisional until the school calendar is settled.
const recapSemesters = {
    [Schools.BELL]: {
        "26-27": {
            S1: {start: date(2026, 8, 13), end: date(2026, 12, 28), drop: date(2027, 5, 31)},
            S2: {start: date(2027, 1, 6), end: date(2027, 5, 31), drop: date(2027, 5, 31)}
        }
    }
};

// Every threshold. Percents are in points; weeks are Monday to Sunday
const RULES = {
    weekMin: 5, notesPerDay: 4,
    comebackRise: 5, comebackDip: 2, comebackAfterWeeks: 3, comebackBeforeEndWeeks: 2,
    finishRise: 2, finishWeeks: 4,
    runMin: 5,
    steadyRange: 3, steadyFrom: 4, steadyWeeks: 6,
    praiseMin: 80, // a strong finish or steady class below this would read as a joke
    moverRise: 0.5,
    raceMinLanes: 3, raceMaxLanes: 8, raceWeeks: 6, passWeeks: 3,
    minAssignments: 20, minShareStudents: 50,
    averageRise: 1.5, perfectMin: 10, perfectShare: 0.3, leadShare: 0.8, leadMinClasses: 3, streakDays: 14
};

const round1 = (n) => Math.round(n * 10) / 10;

function addDays(t, days) {
    let d = new Date(t);
    d.setDate(d.getDate() + days);
    return d.getTime();
}

function mondayOf(t) {
    let d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return addDays(d.getTime(), -((d.getDay() + 6) % 7));
}

function dueDate(assignment) {
    let [month, day, year] = assignment.date.split("/").map(Number);
    return date(year, month, day);
}

function isoDate(t) {
    let d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const monthName = (t) => new Date(t).toLocaleDateString("en-US", {month: "long"});

const isGraded = (g) => g.exclude !== true && g.points_gotten !== false && g.points_possible > 0;
const isPerfect = (g) => isGraded(g) && g.points_gotten >= g.points_possible;

const allSemesters = () => Object.entries(recapSemesters).flatMap(([school, terms]) => Object.entries(terms).flatMap(([term, semesters]) =>
    Object.entries(semesters).map(([semester, range]) => ({school, term, semester, ...range}))));

// Off production every semester is open, so Recap can be tried before its drop
const isOpen = (school, term, semester, now, production) =>
    allSemesters().some(s => s.school === school && s.term === term && s.semester === semester && (!production || now >= s.drop));

function openSemesters(school, grades, now, production) {
    return allSemesters().filter(s => s.school === school && grades[s.term]?.[s.semester]?.length && isOpen(school, s.term, s.semester, now, production))
        .sort((a, b) => b.start - a.start).map(({term, semester}) => ({term, semester}));
}

function weekStarts(classes, range) {
    let due = classes.flatMap(c => c.grades.map(dueDate)).filter(t => t < range.end);
    let last = due.reduce((a, b) => Math.max(a, b), range.start);
    let weeks = [];
    for (let monday = mondayOf(range.start); monday <= last; monday = addDays(monday, 7)) {
        weeks.push(monday);
    }
    return weeks;
}

// getOverallGrade() in public/js/authorized_index.js, without added weights
function calculatePercent(grades, weights) {
    let graded = grades.filter(a => !a.exclude && a.points_gotten !== false && a.points_possible !== false);
    let sum = (list, key) => list.reduce((total, a) => total + a[key], 0);
    let values = Object.values(weights?.weights ?? {});
    if (!weights || weights.hasWeights === false || values.some(v => !v && v !== 0)) {
        let possible = sum(graded, "points_possible");
        return possible ? sum(graded, "points_gotten") / possible * 100 : null;
    }
    let total = 0, totalWeight = 0;
    for (let [category, weight] of Object.entries(weights.weights)) {
        let inCategory = graded.filter(a => a.category === category);
        let possible = sum(inCategory, "points_possible");
        if (!possible) continue;
        total += Math.round(sum(inCategory, "points_gotten") / possible * 100 * 100) / 100 * weight;
        totalWeight += weight;
    }
    return totalWeight ? total / totalWeight : null;
}

// The class's assignments as they were before a sync
function undoSync(grades, changeData, className) {
    let added = new Set(changeData.added?.[className]);
    let old = [...changeData.modified?.[className] ?? [], ...changeData.removed?.[className] ?? []];
    let replaced = new Set(old.map(g => g.psaid));
    return [...grades.filter(g => !added.has(g.psaid) && !replaced.has(g.psaid)), ...old];
}

// The syncs of the class's own semester, oldest first. Entries don't say which semester they were, and another one can have a
// class of the same name, so go by whose assignments they touch. One that touches none belongs with the one before it
function classSyncs(user, cls) {
    let {class_name: name, grades} = cls, own = new Set(grades.map(g => g.psaid)), mine = true;
    return [...user.alerts?.lastUpdated ?? []].sort((a, b) => a.timestamp - b.timestamp).filter(({changeData}) => {
        let ids = [...changeData.added?.[name] ?? [], ...[...changeData.modified?.[name] ?? [], ...changeData.removed?.[name] ?? []].map(g => g.psaid)];
        if (ids.length) mine = ids.some(id => own.has(id));
        return mine;
    });
}

// Each sync in range, oldest first, with PowerSchool's percent after it (undefined when a lock hid it) and the one worked out
// from the assignments at the time. Only the values before a sync are saved, so walk back from today, through any after the range
function walkSyncs(user, cls, range, weights) {
    let entries = classSyncs(user, cls).reverse(), steps = [];
    let synced = new Set(entries.flatMap(e => e.changeData.added?.[cls.class_name] ?? []));
    // The past-years sync adds work without an entry. When it did isn't known, so neither is what the percent was before it
    let grades = cls.grades.filter(g => synced.has(g.psaid));
    let after = grades.length === cls.grades.length ? cls.overall_percent : undefined;
    for (let entry of entries) {
        let {changeData} = entry, percent = after;
        if (entry.ps_locked) {
            // The past-years sync can fill in a real final for the newest sync later
            let filled = entry === entries[0] && !cls.ps_locked && typeof after === "number";
            if (!filled) percent = undefined;
            // A locked sync keeps the last percent it had, or false
            if (after === false || filled) after = undefined;
        }
        if (entry.timestamp >= range.start && entry.timestamp < range.end) {
            steps.unshift({entry, percent, worked: calculatePercent(grades, weights)});
        }

        let before = changeData.overall?.[cls.class_name]?.overall_percent;
        if (before !== undefined) after = before;
        grades = undoSync(grades, changeData, cls.class_name);
    }
    return steps;
}

// Whether a worked-out percent is PowerSchool's, to its own decimals
function agrees(worked, percent) {
    let decimals = String(percent).split(".")[1]?.length ?? 0;
    return worked !== null && Math.abs(Number(worked.toFixed(decimals)) - percent) < 0.1 + 1e-9;
}

// Worked-out percents are used only if they agree with PowerSchool's latest one. With none to compare, the weights must be complete
function weightsCheckOut(steps, weights) {
    let known = steps.findLast(s => typeof s.percent === "number");
    if (known) return agrees(known.worked, known.percent);
    let values = Object.values(weights?.weights ?? {});
    return weights?.hasWeights === false || values.length > 0 && values.every(v => typeof v === "number");
}

function percentSteps(user, cls, range, weights) {
    let steps = walkSyncs(user, cls, range, weights);
    let trusted = weightsCheckOut(steps, weights);
    return steps.map(({entry, percent, worked}) => {
        if (percent === undefined) percent = trusted ? worked : null;
        return {entry, percent: percent === false ? null : percent};
    });
}

function gradeHistory(user, cls, range, weights) {
    let points = percentSteps(user, cls, range, weights)
        .filter(s => s.percent !== null)
        .map(s => ({t: s.entry.timestamp, percent: round1(s.percent)}));
    return points.filter((p, i) => i === 0 || i === points.length - 1 || p.percent !== points[i - 1].percent);
}

function finalPercent(user, cls, range, weights) {
    if (!cls.ps_locked) return typeof cls.overall_percent === "number" ? cls.overall_percent : null;
    return weightsCheckOut(walkSyncs(user, cls, range, weights), weights) ? calculatePercent(cls.grades, weights) : null;
}

function weekly(history, weeks) {
    return weeks.map(monday => history.findLast(p => p.t < addDays(monday, 7))?.percent ?? null);
}

// Work posted after the last sync in range still counts toward the final, so the line ends on it
function endingOn(final, history, range) {
    return history.at(-1)?.percent === final ? history : [...history, {t: range.end - 1, percent: final}];
}

// The classes slides 4 to 7 can talk about. Syncs are saved by class name, so two classes sharing one can't be told apart
function makeTracks(user, classes, range, weeks, weights, nonAcademic) {
    return classes.flatMap((cls, classIndex) => {
        let className = cls.class_name;
        if (nonAcademic.has(className) || classes.filter(c => c.class_name === className).length > 1) return [];
        let classWeights = weights.find(w => w.className === className);
        let final = finalPercent(user, cls, range, classWeights);
        if (final === null) return [];
        let history = endingOn(round1(final), gradeHistory(user, cls, range, classWeights), range);
        let seen = percentSteps(user, cls, range, classWeights).filter(step => step.percent !== null).map(step => step.entry.timestamp);
        return [{
            className, classIndex, final: round1(final), history, weekly: weekly(history, weeks), grades: cls.grades,
            // Weeks with a sync. weekly holds the last grade through the others, so they prove nothing
            synced: weeks.map(monday => seen.some(t => t >= monday && t < addDays(monday, 7))),
            weights: classWeights, checksOut: cls.ps_locked || agrees(calculatePercent(cls.grades, classWeights), final)
        }];
    });
}

function pileSlide(classes, weeks) {
    let count = classes.reduce((n, c) => n + c.grades.length, 0);
    return {
        count: count,
        perWeek: Math.round(count / weeks.length),
        classes: classes.map((c, classIndex) => ({classIndex, count: c.grades.length})).filter(c => c.count)
    };
}

function weekSlide(classes, weeks) {
    let listed = classes.flatMap((c, classIndex) => c.grades.map(g => ({name: g.assignment_name, classIndex, due: dueDate(g)})));
    let worst = null;
    for (let monday of weeks) {
        let items = listed.filter(a => a.due >= monday && a.due < addDays(monday, 7));
        if (items.length >= RULES.weekMin && items.length >= (worst?.items.length ?? 0)) worst = {monday, items};
    }
    if (!worst) return null;
    let days = [0, 1, 2, 3, 4, 5, 6].map(i => {
        let day = addDays(worst.monday, i);
        return {date: isoDate(day), items: worst.items.filter(a => a.due === day)};
    });
    let busiest = days.reduce((a, b) => b.items.length > a.items.length ? b : a);
    return {
        start: isoDate(worst.monday),
        count: worst.items.length,
        busiest: {date: busiest.date, count: busiest.items.length},
        days: days.filter((d, i) => i < 5 || d.items.length).map(({date, items}) => ({
            date: date,
            items: items.slice(0, RULES.notesPerDay).map(({name, classIndex}) => ({name, classIndex})),
            more: Math.max(0, items.length - RULES.notesPerDay)
        }))
    };
}

const highest = (list, key) => list.reduce((a, b) => a && a[key] >= b[key] ? a : b, null);

function findComeback(track, weeks) {
    let from = addDays(weeks[0], RULES.comebackAfterWeeks * 7), to = addDays(weeks.at(-1), 7 - RULES.comebackBeforeEndWeeks * 7);
    let low = track.history.filter(p => p.t >= from && p.t < to).reduce((a, b) => a && a.percent <= b.percent ? a : b, null);
    if (!low) return null;
    let dipped = track.history.some(p => p.t < low.t && round1(p.percent - low.percent) >= RULES.comebackDip);
    let change = round1(track.final - low.percent);
    if (!dipped || change < RULES.comebackRise) return null;
    return {track, change, low, weeks: Math.max(1, Math.round((track.history.at(-1).t - low.t) / (7 * 24 * 60 * 60 * 1000)))};
}

// How much a class rose over the last weeks, or null if no sync shows where it was as they began
function lateRise(track) {
    let start = track.weekly.length - 1 - RULES.finishWeeks;
    let seen = track.synced[start] || track.synced[start - 1];
    return seen && track.weekly[start] !== null ? round1(track.final - track.weekly[start]) : null;
}

function findFinish(track) {
    let change = lateRise(track);
    if (change === null || track.final < RULES.praiseMin) return null;
    return change >= RULES.finishRise ? {track, change, weeks: RULES.finishWeeks} : null;
}

function findRun(track) {
    let run = 0, longest = 0;
    for (let g of track.grades.filter(isGraded).sort((a, b) => dueDate(a) - dueDate(b))) {
        run = isPerfect(g) ? run + 1 : 0;
        longest = Math.max(longest, run);
    }
    return longest >= RULES.runMin ? {track, run: longest} : null;
}

// How far apart a class's highest and lowest weeks were once grades had settled, or null with too few synced weeks to say
function spread(track) {
    let settled = track.weekly.filter((p, week) => week >= RULES.steadyFrom && track.synced[week] && p !== null);
    return settled.length >= RULES.steadyWeeks ? round1(Math.max(...settled) - Math.min(...settled)) : null;
}

function findSteady(track) {
    let range = spread(track);
    return range !== null && range <= RULES.steadyRange && track.final >= RULES.praiseMin ? {track, calm: -range} : null;
}

function graphSlide(tracks, weeks) {
    let kinds = [["comeback", findComeback, "change"], ["finish", findFinish, "change"], ["run", findRun, "run"], ["steady", findSteady, "calm"]];
    for (let [kind, find, key] of kinds) {
        let best = highest(tracks.map(t => find(t, weeks)).filter(Boolean), key);
        if (!best) continue;
        let {track, low = null, change = null, run = null, weeks: lasted = null} = best;
        let first = track.history[0]?.t, span = track.history.at(-1)?.t - first;
        let x = (t) => span ? (t - first) / span : 0;
        return {
            kind, className: track.className, classIndex: track.classIndex, low: low && {date: isoDate(low.t), percent: low.percent, x: x(low.t)}, final: track.final, change, weeks: lasted, run,
            settled: monthName(weeks[Math.min(RULES.steadyFrom, weeks.length - 1)]),
            points: track.history.map(p => ({x: x(p.t), percent: p.percent}))
        };
    }
    return null;
}

// The assignment a final grade would miss most: the final, less what it would be without it. When it was handed in makes no
// difference, unlike how far the grade moved that day, which is mostly a matter of how little else was in yet
function moverSlide(tracks) {
    let moves = tracks.filter(t => t.checksOut).flatMap(({className, classIndex, grades, weights}) => {
        let total = calculatePercent(grades, weights);
        return grades.filter(isGraded).map(g => {
            let without = calculatePercent(grades.filter(other => other !== g), weights);
            return {name: g.assignment_name, className, classIndex, gotten: g.points_gotten, possible: g.points_possible, change: without === null ? 0 : round1(total - without)};
        });
    });
    return highest(moves.filter(m => m.change >= RULES.moverRise), "change");
}

function raceSlide(tracks, weeks) {
    let racing = tracks.filter(t => t.weekly.filter((p, week) => p !== null && t.synced[week]).length >= RULES.raceWeeks)
        .sort((a, b) => b.final - a.final).slice(0, RULES.raceMaxLanes).sort((a, b) => a.classIndex - b.classIndex);
    let lanes = racing.map(({className, classIndex, weekly, final}) => ({className, classIndex, percents: [...weekly.slice(0, -1), final], final}));
    if (lanes.length < RULES.raceMinLanes) return null;
    let top = Math.max(...lanes.map(l => l.final));
    let winners = lanes.filter(l => l.final === top);
    let passed = null;
    for (let week = weeks.length - 2; week >= weeks.length - 1 - RULES.passWeeks && winners.length === 1 && !passed; week--) {
        if (!racing.some(t => t.synced[week])) continue;
        let leader = highest(lanes.map(l => ({className: l.className, percent: l.percents[week] ?? -1})), "percent");
        if (leader.percent > (winners[0].percents[week] ?? -1)) passed = leader.className;
    }
    return {weeks: weeks.length, lanes, winners: winners.map(l => l.classIndex), passed};
}

// Days with a visit, a sync or a login
function activeDays(user, range) {
    let toDay = (t) => new Date(t).setHours(0, 0, 0, 0);
    let syncs = (user.alerts?.lastUpdated ?? []).map(u => u.timestamp);
    return [...new Set([...user.visitDays ?? [], ...syncs, ...user.loggedIn ?? []].map(toDay))]
        .filter(d => d >= range.start && d < range.end).sort((a, b) => a - b);
}

function longestStreak(days) {
    let longest = 0, run = 0;
    days.forEach((day, i) => {
        run = i && addDays(days[i - 1], 1) === day ? run + 1 : 1;
        longest = Math.max(longest, run);
    });
    return longest;
}

function averageRise(tracks) {
    let rises = tracks.map(lateRise).filter(rise => rise !== null);
    return rises.length ? round1(rises.reduce((a, b) => a + b, 0) / rises.length) : 0;
}

// The largest share of the race's synced weeks any one class led, ties included
function leadShare(race, tracks) {
    if (!race) return 0;
    let weeks = race.lanes[0].percents.map((_, week) => race.lanes.map(l => l.percents[week]))
        .filter((percents, week) => tracks.some(t => t.synced[week]) && percents.filter(p => p !== null).length >= RULES.leadMinClasses);
    let led = race.lanes.map((_, lane) => weeks.filter(percents => percents[lane] === Math.max(...percents)).length);
    return weeks.length ? Math.max(...led) / weeks.length : 0;
}

// The first that fits wins. A Juggler is anyone else, so nothing said about one may depend on their grades
const TYPES = [
    {id: "comeback", fits: ({graph}) => graph?.kind === "comeback"},
    {id: "finisher", fits: ({tracks}) => averageRise(tracks) >= RULES.averageRise},
    {id: "perfect", fits: ({graded}) => {
        let perfect = graded.filter(isPerfect).length;
        return perfect >= RULES.perfectMin && perfect / graded.length >= RULES.perfectShare;
    }},
    {id: "frontrunner", fits: ({race, tracks}) => leadShare(race, tracks) >= RULES.leadShare},
    {id: "streak", fits: ({days}) => longestStreak(days) >= RULES.streakDays},
    {id: "steady", fits: ({tracks}) => tracks.length > 0 && tracks.map(spread).every(range => range !== null && range <= RULES.steadyRange)},
    {id: "juggler", fits: () => true}
];

const pickType = (facts) => TYPES.find(type => type.fits(facts)).id;

function buildStory(user, term, semester, nonAcademic = new Set()) {
    let range = recapSemesters[user.school]?.[term]?.[semester];
    let classes = user.grades?.[term]?.[semester];
    if (!range || !classes?.length) return null;

    let weeks = weekStarts(classes, range);
    let tracks = makeTracks(user, classes, range, weeks, user.weights?.[term]?.[semester] ?? [], nonAcademic);
    let pile = pileSlide(classes, weeks);
    if (pile.count < RULES.minAssignments) return {eligible: false, reason: "assignments"};
    if (!tracks.length) return {eligible: false, reason: "final"};

    let week = weekSlide(classes, weeks), graph = graphSlide(tracks, weeks), race = raceSlide(tracks, weeks), mover = moverSlide(tracks);
    let graded = classes.flatMap(c => c.grades.filter(isGraded)), days = activeDays(user, range);
    let top = [...tracks].sort((a, b) => b.final - a.final || b.grades.filter(isGraded).length - a.grades.filter(isGraded).length)[0];
    return {
        eligible: true, term, semester,
        name: user.personalInfo?.firstName || null,
        since: monthName(range.start),
        pile, week, graph,
        mover: mover && {...mover, continues: graph?.kind === "comeback" && graph.classIndex === mover.classIndex}, race,
        type: {id: pickType({graph, race, tracks, graded, days}), share: null},
        stats: {assignments: pile.count, worstWeek: week?.count ?? null, perfect: graded.filter(isPerfect).length, days: days.length, topClass: top.className}
    };
}

module.exports = {
    RULES, TYPES, recapSemesters, allSemesters, isOpen, openSemesters, weekStarts, calculatePercent, percentSteps, gradeHistory, finalPercent, weekly, isGraded, isPerfect, makeTracks, pileSlide,
    weekSlide, graphSlide, moverSlide, raceSlide, activeDays, longestStreak, pickType, buildStory
};
