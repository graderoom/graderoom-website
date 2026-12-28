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

// The class's percent after each sync. Only the values before a sync are saved, so walk back from the current one.
function gradeHistory(user, cls, range) {
    let entries = user.alerts.lastUpdated
        .filter(e => e.timestamp >= range.start && e.timestamp < range.end)
        .sort((a, b) => b.timestamp - a.timestamp);
    let after = cls.overall_percent, unseen = new Set(cls.grades.map(g => g.psaid)), points = [];
    for (let {timestamp, changeData, ps_locked} of entries) {
        let newest = timestamp === entries[0].timestamp;
        if (typeof after === "number" && (newest || !ps_locked)) points.unshift({t: timestamp, percent: round1(after)});
        if (ps_locked) after = undefined;   // it stored no percent, and didn't save the one it replaced
        let before = changeData.overall?.[cls.class_name]?.overall_percent;
        if (before !== undefined) after = before;
        for (let id of changeData.added?.[cls.class_name] ?? []) unseen.delete(id);
        if (!unseen.size) break;   // everything older is another semester
    }
    return points.filter((p, i) => i === 0 || i === points.length - 1 || p.percent !== points[i - 1].percent);
}

function weekly(history, weeks) {
    return weeks.map(monday => history.findLast(p => p.t < addDays(monday, 7))?.percent ?? null);
}

module.exports = {recapSemesters, openSemesters, weekStarts, gradeHistory, weekly};
