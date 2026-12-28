const {recapSemesters, openSemesters, weekStarts, calculatePercent, gradeHistory, finalPercent, weekly} = require("./recap");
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

    // The past-years sync can fill in a percent that a locked sync stored as false, and unlocks the class
    let filled = userFrom([steps[0], steps[1], {...steps[2], locked: true}]);
    filled.grades["26-27"].S1[0].ps_locked = false;
    check(line(filled), [88, 91.2], "A locked newest sync still ends the line with the stored final");
    check(line(userFrom([88.01, 88.04, 90].map((percent, i) => ({at: D(9, i + 1), classes: [{name: "Chem", percent, grades: [a(1, "08/31/2026")]}]})))),
        [88, 90], "Percents are rounded, and repeats are dropped");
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
