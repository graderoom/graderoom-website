const {recapSemesters, openSemesters, weekStarts, gradeHistory, weekly} = require("./recap");
const {userFrom, assignment} = require("./recapFixtures");

const D = (m, d, y = 2026) => new Date(y, m - 1, d).getTime();

exports.run = (check) => {
    let range = {start: D(8, 13), end: D(12, 28), drop: D(5, 31, 2027)};
    check(recapSemesters.bellarmine["26-27"].S1, range, "Fall 2026 dates");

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
    let locked = (at, classes) => ({at, locked: true, classes: classes.map(c => ({...c, percent: false}))});
    let early = {at: D(8, 25), classes: [{name: "Chem", percent: 85, grades: [a(1, "08/31/2026")]}]};
    check(line(userFrom([early, steps[0], locked(steps[1].at, steps[1].classes), steps[2]])), [85, 91.2], "Grades hidden by a locked sync are left out, not guessed");
    // The past-years sync can fill in a percent that a locked sync stored as false
    check(line(userFrom([steps[0], steps[1], {...steps[2], locked: true}])), [88, 91.2], "A locked newest sync still ends the line with the stored final");
    check(line(userFrom([{at: D(8, 20), classes: [{name: "Chem", percent: false, grades: []}]}, ...steps])), [88, 76.4, 91.2], "No grade yet starts the line later");

    let weeks = weekStarts([{grades: [a(1, "10/15/2026"), a(2, "10/15/2062")]}], range);
    check([weeks[0], weeks.at(-1)], [D(8, 10), D(10, 12)], "A mistyped year doesn't stretch the weeks");
    check(weekly([{t: D(8, 20), percent: 90}, {t: D(9, 2), percent: 95}], [D(8, 10), D(8, 17), D(8, 24), D(8, 31)]), [null, 90, 90, 95], "Weeks hold the last known value");

    check(openSemesters("bellarmine", {"26-27": {S1: [{}]}}, D(1, 5, 2027), true), [], "Nothing opens before its drop");
    check(openSemesters("bellarmine", {"26-27": {S1: [{}]}}, D(1, 5, 2027), false), [{term: "26-27", semester: "S1"}], "Everything is open off production");
    check(openSemesters("bellarmine", {"26-27": {S1: [{}], S2: [{}]}}, D(5, 31, 2027), true),
        [{term: "26-27", semester: "S2"}, {term: "26-27", semester: "S1"}], "Newest semester comes first");
    check(openSemesters("ndsj", {"26-27": {S1: [{}]}}, D(7, 1, 2027), true), [], "Other schools have none");
};

if (require.main === module) {
    const assert = require("assert");
    let total = 0, failed = 0;
    exports.run((actual, expected, name) => {
        total++;
        try {
            assert.deepStrictEqual(actual, expected);
        } catch (e) {
            failed++;
            console.log(`FAIL: ${name}\n${e.message}`);
        }
    });
    console.log(`${total - failed}/${total} Recap tests passed`);
    process.exit(failed ? 1 : 0);
}
