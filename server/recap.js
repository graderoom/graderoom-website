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

function openSemesters(school, grades, now, production) {
    let open = [];
    for (let [term, semesters] of Object.entries(recapSemesters[school] ?? {})) {
        for (let [semester, range] of Object.entries(semesters)) {
            if (grades[term]?.[semester]?.length && (!production || now >= range.drop)) {
                open.push({term, semester, start: range.start});
            }
        }
    }
    return open.sort((a, b) => b.start - a.start).map(({term, semester}) => ({term, semester}));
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

// Each sync of the semester, oldest first, with PowerSchool's percent after it (undefined when a lock hid it)
// and the one worked out from the assignments at the time. Only the values before a sync are saved, so walk back.
function walkSyncs(user, cls, range, weights) {
    let entries = user.alerts.lastUpdated
        .filter(e => e.timestamp >= range.start && e.timestamp < range.end)
        .sort((a, b) => b.timestamp - a.timestamp);
    let grades = cls.grades, after = cls.overall_percent, steps = [];
    let unseen = new Set(cls.grades.map(g => g.psaid));
    for (let entry of entries) {
        let {changeData} = entry, percent = after;
        if (entry.ps_locked) {
            // The past-years sync can fill in a real final for the newest sync later
            let filled = entry === entries[0] && !cls.ps_locked && typeof after === "number";
            if (!filled) percent = undefined;
            // A locked sync keeps the last percent it had, or false
            if (after === false || filled) after = undefined;
        }
        steps.unshift({entry, percent, worked: calculatePercent(grades, weights)});

        let before = changeData.overall?.[cls.class_name]?.overall_percent;
        if (before !== undefined) after = before;
        grades = undoSync(grades, changeData, cls.class_name);
        for (let id of changeData.added?.[cls.class_name] ?? []) unseen.delete(id);
        if (!unseen.size) break;   // everything older is another semester
    }
    return steps;
}

// Worked-out percents are used only if they agree with PowerSchool's latest one, to its own decimals
function weightsCheckOut(steps) {
    let known = steps.findLast(s => typeof s.percent === "number");
    if (!known) return true;
    let decimals = String(known.percent).split(".")[1]?.length ?? 0;
    return known.worked !== null && Math.abs(Number(known.worked.toFixed(decimals)) - known.percent) < 0.1 + 1e-9;
}

function percentSteps(user, cls, range, weights) {
    let steps = walkSyncs(user, cls, range, weights);
    let trusted = weightsCheckOut(steps);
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
    return weightsCheckOut(walkSyncs(user, cls, range, weights)) ? calculatePercent(cls.grades, weights) : null;
}

function weekly(history, weeks) {
    return weeks.map(monday => history.findLast(p => p.t < addDays(monday, 7))?.percent ?? null);
}

module.exports = {recapSemesters, openSemesters, weekStarts, calculatePercent, percentSteps, gradeHistory, finalPercent, weekly};
