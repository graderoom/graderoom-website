// Builds user docs the way syncs would, for the Recap tests and the local seed.
const {isDeepStrictEqual} = require("util");
const {Schools} = require("./enums");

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

module.exports = {assignment, userFrom};
