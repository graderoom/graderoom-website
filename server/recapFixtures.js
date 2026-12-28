// Builds user docs the way syncs would, for the Recap tests and the local seed.
const {isDeepStrictEqual} = require("util");
const {Schools} = require("./enums");
const {USERS_COLLECTION_NAME, hash} = require("./dbHelpers");

function assignment(psaid, date, gotten, possible, extra = {}) {
    return {
        assignment_name: `Assignment ${psaid}`,
        date: date,
        category: "Homework",
        grade_percent: gotten !== false && possible ? Math.round(gotten / possible * 10000) / 100 : false,
        points_gotten: gotten,
        points_possible: possible,
        exclude: false,
        missing: false,
        late: false,
        psaid: psaid,
        description: false,
        comment: false,
        ...extra
    };
}

function storedClass({name, percent, grades}, locked) {
    return {
        class_name: name,
        teacher_name: "Teacher",
        overall_percent: percent,
        overall_letter: false,
        student_id: "1",
        section_id: "1",
        ps_locked: locked,
        local_scrape: true,
        grades: grades
    };
}

// Same result as the changeData in updateGradesFromUser() (dbClient.js)
function changes(oldClasses, newClasses, locked) {
    let added = {}, modified = {}, removed = {}, overall = {};
    let gradeFields = ({description, comment, ...rest}) => rest;
    for (let cls of newClasses) {
        let old = oldClasses.find(o => o.class_name === cls.class_name);
        let oldIds = new Set(old?.grades.map(g => g.psaid));
        let newIds = cls.grades.map(g => g.psaid).filter(id => !oldIds.has(id));
        if (newIds.length) added[cls.class_name] = newIds;
    }
    for (let old of oldClasses) {
        let cls = newClasses.find(n => n.class_name === old.class_name);
        if (!cls) continue;
        let current = new Map(cls.grades.map(g => [g.psaid, g]));
        let changed = old.grades.filter(g => current.has(g.psaid) && !isDeepStrictEqual(gradeFields(g), gradeFields(current.get(g.psaid))));
        if (changed.length) modified[cls.class_name] = changed;
        let gone = old.grades.filter(g => !current.has(g.psaid));
        if (gone.length) removed[cls.class_name] = gone;
        let before = Object.fromEntries(Object.entries(old)
            .filter(([k, v]) => !["grades", "class_name", "ps_locked"].includes(k) && cls[k] !== v));
        if (!locked && Object.keys(before).length) overall[cls.class_name] = before;
    }
    return {added, modified, removed, overall};
}

// Steps are syncs, oldest first
function userFrom(steps, extra = {}) {
    let grades = {}, lastUpdated = [];
    for (let {at, locked = false, term = "26-27", semester = "S1", classes} of steps) {
        let newClasses = classes.map(c => storedClass(c, locked));
        grades[term] ??= {};
        lastUpdated.push({
            timestamp: at,
            changeData: changes(grades[term][semester] ?? [], newClasses, locked),
            ps_locked: locked,
            local_scrape: true
        });
        grades[term][semester] = newClasses;
    }
    return {
        school: Schools.BELL,
        grades: grades,
        alerts: {lastUpdated: lastUpdated},
        visitDays: [],
        loggedIn: [],
        personalInfo: {firstName: "Alex", lastName: "Student", graduationYear: 2028},
        ...extra
    };
}

const SYNC_DAYS = [[8, 28], [9, 4], [9, 11], [9, 18], [9, 25], [10, 2], [10, 9], [10, 16], [10, 23], [10, 30], [11, 6], [11, 13], [11, 20], [11, 27],
    [12, 4], [12, 11], [12, 18]];
const PERCENTS = {
    Chemistry: [88, 87.2, 86, 85, 84, 81.5, 79, 76.4, 78, 79.5, 82, 85.1, 86, 86.5, 88, 89.5, 91.2],
    English: [93, 93.2, 93.5, 93.8, 94, 94.3, 94.6, 95, 95, 95.1, 95.1, 95.2, 95.2, 95.1, 95, 94.8, 94.6],
    History: [91, 90.6, 90.2, 90, 90.5, 91, 92, 92.5, 92.6, 92.8, 93, 93, 93.2, 93.3, 93.5, 93.6, 93.8],
    Spanish: [90, 91, 91.5, 92, 91.8, 91.5, 91.2, 91, 91.6, 92.2, 92.6, 93, 93.6, 94, 94.5, 95.1, 96.1],
    Algebra: [92, 91.8, 91.5, 91, 90.5, 90, 89.5, 89, 89.3, 89.7, 90, 90, 89.6, 89, 88.5, 89, 89.3]
};
// Day of the week (0 is Monday), class and name
const WORST_WEEK = [
    [0, "Chemistry", "Chem lab"], [0, "English", "Essay draft"], [1, "Spanish", "Vocab quiz"], [2, "Algebra", "Problem set"], [2, "History", "Reading"],
    [2, "Chemistry", "Lab notes"], [3, "History", "Map quiz"], [4, "Chemistry", "Unit 4 Test"], [4, "English", "Essay"], [4, "Spanish", "Oral exam"],
    [4, "Algebra", "Problem set 2"]
];

// The student in the mockup: 143 assignments, a comeback in Chemistry, and Spanish passing English at the end.
// Chemistry's scores and weights add up to its final 91.2, and to 88.8 without the Unit 6 Test
function full(extra = {}) {
    let names = Object.keys(PERCENTS), all = [], id = 0, perfect = 0;
    let add = (week, day, className, name, gotten, possible, category = "Homework") => {
        let due = new Date(2026, 7, 17 + week * 7 + day);
        let date = `${String(due.getMonth() + 1).padStart(2, "0")}/${String(due.getDate()).padStart(2, "0")}/${due.getFullYear()}`;
        all.push({className, due, grade: assignment(++id, date, gotten, possible, {assignment_name: name, category})});
    };
    for (let week = 0; week < 18; week++) {
        if (week === 8) {
            WORST_WEEK.forEach(([day, className, name]) => name === "Unit 4 Test"
                ? add(week, day, className, name, 44, 50, "Tests") : add(week, day, className, name, 9, 10));
            continue;
        }
        // The Unit 6 Test is Chemistry's only work that week
        let unitTest = week === 12, count = week < 4 ? 7 : 8;
        if (unitTest) add(week, 3, "Chemistry", "Unit 6 Test", 48, 50, "Tests");
        for (let i = unitTest ? 1 : 0; i < count; i++) {
            let className = unitTest ? names[1 + i % 4] : names[(week + i) % 5];
            let isPerfect = className !== "Chemistry" && (week + i) % 3 === 0 && perfect < 27;
            if (isPerfect) perfect++;
            add(week, i % 5, className, `Homework ${id + 1}`, isPerfect ? 10 : 9, 10);
        }
    }
    // 64 days: every sync, plus Mondays, Tuesdays and 13 Wednesdays
    let visitDays = SYNC_DAYS.flatMap(([month, day], i) => [4, 3, ...i < 13 ? [2] : [], 0].map(back => new Date(2026, month - 1, day - back).getTime()));
    return userFrom(SYNC_DAYS.map(([month, day], i) => {
        let at = new Date(2026, month - 1, day, 15).getTime();
        return {
            at: at,
            classes: names.map(name => ({
                name: name, percent: PERCENTS[name][i], grades: all.filter(a => a.className === name && a.due.getTime() <= at).map(a => a.grade)
            }))
        };
    }), {
        visitDays: visitDays,
        weights: {"26-27": {S1: [{className: "Chemistry", hasWeights: true, weights: {Homework: 40, Tests: 60}}]}},
        ...extra
    });
}

// `count` assignments spread over the semester, all in one sync
function oneSync(count, percent = 90) {
    let grades = Array.from({length: count}, (_, i) => {
        let due = new Date(2026, 7, 17 + i * 3);
        return assignment(i + 1, `${String(due.getMonth() + 1).padStart(2, "0")}/${String(due.getDate()).padStart(2, "0")}/${due.getFullYear()}`, 9, 10);
    });
    return userFrom([{at: new Date(2026, 11, 18, 15).getTime(), classes: [{name: "Math", percent, grades: grades}]}]);
}

const sparse = () => oneSync(30);
const tooFew = () => oneSync(19);

function falling() {
    let user = full(), classes = user.grades["26-27"].S1;
    let drop = (className, i) => Math.round((95 - Object.keys(PERCENTS).indexOf(className) * 2 - i * 1.1) * 10) / 10;
    user.alerts.lastUpdated.forEach(({changeData}, i) => {
        for (let className in PERCENTS) {
            if (i > 0) changeData.overall[className] = {overall_percent: drop(className, i - 1)};
        }
    });
    classes.forEach(c => c.overall_percent = drop(c.class_name, SYNC_DAYS.length - 1));
    return user;
}

function longNames() {
    let user = full(), long = "AP United States History and Government";
    let rename = (changes) => {
        if ("History" in changes) {
            changes[long] = changes.History;
            delete changes.History;
        }
    };
    let history = user.grades["26-27"].S1.find(c => c.class_name === "History");
    history.class_name = long;
    history.grades.find(g => g.assignment_name === "Reading").assignment_name = "<img src=x onerror=alert(1)> Chapter 14 Free Response Practice";
    user.alerts.lastUpdated.forEach(({changeData}) => Object.values(changeData).forEach(rename));
    return user;
}

// Puts a fixture on an account that already exists, in the given Mongo database. Only for tests and local accounts
async function save(mongoDb, username, {grades, alerts, visitDays, weights = {}}) {
    await mongoDb.collection(`${USERS_COLLECTION_NAME}_${hash(username)}`)
        .updateOne({username}, {$set: {grades, "alerts.lastUpdated": alerts.lastUpdated, visitDays, weights, loggedIn: []}});
}

module.exports = {save, assignment, userFrom, full, oneSync, sparse, tooFew, falling, longNames};
