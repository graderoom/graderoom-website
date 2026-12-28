const {
    recapSemesters, openSemesters, weekStarts, calculatePercent, gradeHistory, finalPercent, weekly, makeTracks, pileSlide, weekSlide, graphSlide, moverSlide, raceSlide,
    activeDays, longestStreak, pickType, buildStory
} = require("./recap");
const {userFrom, assignment, full, oneSync, sparse, tooFew, falling, longNames} = require("./recapFixtures");

const D = (m, d, y = 2026) => new Date(y, m - 1, d).getTime();

exports.run = (check) => {
    testHistory(check);
    testSlides(check);
    testTypes(check);
    testStory(check);
};

function testHistory(check) {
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
    check([bioFinal(around.slice(1, 2), w(70, null)), bioFinal(around.slice(1, 2), undefined), bioFinal(around.slice(1, 2), w(70, 30))], [null, null, 86.5],
        "With no PowerSchool grade to check against, only complete weights are trusted");

    // The past-years sync can fill in a percent that a locked sync stored as false, and unlocks the class
    let filled = userFrom([steps[0], steps[1], {...steps[2], locked: true}]);
    filled.grades["26-27"].S1[0].ps_locked = false;
    check(line(filled), [88, 91.2], "A locked newest sync still ends the line with the stored final");
    check(line(userFrom([88.01, 88.04, 90].map((percent, i) => ({at: D(9, i + 1), classes: [{name: "Chem", percent, grades: [a(1, "08/31/2026")]}]})))),
        [88, 90], "Percents are rounded, and repeats are dropped");
    check(line(userFrom([{at: D(8, 20), classes: [{name: "Chem", percent: false, grades: []}]}, ...steps])), [88, 76.4, 91.2], "No grade yet starts the line later");

    // Work entered over break: the final is in the stored grades, but it isn't what the class had in December
    let quiz = {at: D(12, 8), classes: [{name: "Chem", percent: 88, grades: [a(1, "08/31/2026"), a(2, "12/07/2026")]}]};
    let exam3 = {at: D(1, 3, 2027), classes: [{name: "Chem", percent: 94, grades: [a(1, "08/31/2026"), a(2, "12/07/2026"), a(3, "12/16/2026")]}]};
    check(line(userFrom([{...steps[0], classes: [{...steps[0].classes[0], percent: 87.9}]}, quiz, exam3])), [87.9, 88], "A sync after the end doesn't change what came before");
    let overall = {...quiz, at: D(1, 3, 2027), classes: [{...quiz.classes[0], percent: 94}]};
    check(line(userFrom([steps[0], quiz, overall])), [88, 88], "Nor does a final changed with no new assignment");
    let next = {at: D(1, 8, 2027), semester: "S2", classes: [{name: "Chem", percent: 50, grades: [a(70, "01/07/2027")]}]};
    let next2 = {...next, at: D(1, 15, 2027), classes: [{name: "Chem", percent: 60, grades: [a(70, "01/07/2027"), a(71, "01/14/2027")]}]};
    check(line(userFrom([...steps, next, next2])), [88, 76.4, 91.2], "Nor does the next semester's class of the same name");
    let spring = {start: D(1, 6, 2027), end: D(5, 31, 2027)};
    let springLine = (user) => gradeHistory(user, user.grades["26-27"].S2[0], spring).map(p => p.percent);
    let fallLate = {at: D(1, 7, 2027), classes: [{name: "Chem", percent: 62, grades: [...steps[2].classes[0].grades, a(4, "12/17/2026")]}]};
    let june = {at: D(6, 2, 2027), semester: "S2", classes: [{name: "Chem", percent: 65, grades: [a(70, "01/07/2027"), a(71, "01/14/2027"), a(72, "05/28/2027")]}]};
    check(springLine(userFrom([...steps, fallLate, next, next2, june])), [50, 60], "Fall stays out of Spring when Spring's last grade comes in late");
    let refilled = userFrom([steps[0], quiz]);
    refilled.grades["26-27"].S1[0].grades.push(a(9, "12/17/2026"));
    refilled.grades["26-27"].S1[0].overall_percent = 97;
    check(line(refilled), [], "A final from the past-years sync isn't credited to an earlier day");

    let weeks = weekStarts([{grades: [a(1, "10/15/2026"), a(2, "10/15/2062")]}], range);
    check([weeks[0], weeks.at(-1)], [D(8, 10), D(10, 12)], "A mistyped year doesn't stretch the weeks");
    check(weekly([{t: D(8, 20), percent: 90}, {t: D(9, 2), percent: 95}], [D(8, 10), D(8, 17), D(8, 24), D(8, 31)]), [null, 90, 90, 95], "Weeks hold the last known value");

    check(openSemesters("bellarmine", {"26-27": {S1: [{}]}}, D(1, 5, 2027), true), [], "Nothing opens before its drop");
    check(openSemesters("bellarmine", {"26-27": {S1: [{}]}}, D(1, 5, 2027), false), [{term: "26-27", semester: "S1"}], "Everything is open off production");
    check(openSemesters("bellarmine", {"26-27": {S1: [{}], S2: [{}]}}, D(5, 31, 2027), true),
        [{term: "26-27", semester: "S2"}, {term: "26-27", semester: "S1"}], "Newest semester comes first");
    check(openSemesters("ndsj", {"26-27": {S1: [{}]}}, D(7, 1, 2027), true), [], "Other schools have none");
}

function testSlides(check) {
    let range = recapSemesters.bellarmine["26-27"].S1;
    let day = (n) => new Date(2026, 7, 10 + n).getTime();
    let mmdd = (n) => { let d = new Date(day(n)); return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`; };

    let user = full(), classes = user.grades["26-27"].S1, weeks = weekStarts(classes, range);
    let tracks = makeTracks(user, classes, range, weeks, user.weights["26-27"].S1, new Set());
    let pile = pileSlide(classes, weeks);
    check([pile.count, pile.perWeek, pile.classes.reduce((n, c) => n + c.count, 0)], [143, 8, 143], "Pile: every listed assignment, split by class");
    let week = weekSlide(classes, weeks);
    check([week.start, week.count, week.busiest, week.days.map(d => d.items.length)], ["2026-10-12", 11, {date: "2026-10-16", count: 4}, [2, 1, 3, 1, 4]], "Week: the one with the most due");
    check(week.days[1].items, [{name: "Vocab quiz", classIndex: 3}], "Week: notes have the assignment's name and class");
    let graph = graphSlide(tracks, weeks);
    check([graph.kind, graph.className, graph.classIndex, graph.low, graph.final, graph.change, graph.weeks],
        ["comeback", "Chemistry", 0, {date: "2026-10-16", percent: 76.4, x: graph.points[7].x}, 91.2, 14.8, 9], "Graph: the comeback");
    check([graph.points[0], graph.points.at(-1)], [{x: 0, percent: 88}, {x: 1, percent: 91.2}], "Graph: points run from 0 to 1");
    check(moverSlide(tracks), {name: "Unit 6 Test", className: "Chemistry", classIndex: 0, gotten: 48, possible: 50, change: 2.4}, "Mover: the test the final grade would miss most");
    let race = raceSlide(tracks, weeks);
    check([race.weeks, race.lanes.length, race.winners, race.passed, race.lanes[3].final, race.lanes[3].percents.at(-1)], [19, 5, [3], "English", 96.1, 96.1], "Race: the winner and who it passed");

    // Week
    let due = (...days) => [{class_name: "Math", grades: days.map((n, i) => assignment(i, mmdd(n), 9, 10))}];
    let weekOf = (...days) => { let c = due(...days); return weekSlide(c, weekStarts(c, range)); };
    check(weekOf(7, 8, 9, 10), null, "Week: 4 due isn't a worst week");
    check(weekOf(7, 8, 9, 10, 11).count, 5, "Week: 5 due is");
    let crowded = weekOf(7, 7, 7, 7, 7, 7).days[0];
    check([crowded.items.length, crowded.more], [4, 2], "Week: a day shows 4 notes and counts the rest");
    check(weekOf(7, 8, 9, 10, 11, 14, 15, 16, 17, 18).start, "2026-08-24", "Week: a tie goes to the later one");
    check([weekOf(7, 8, 9, 10, 11).days.length, weekOf(7, 8, 9, 10, 12).days.length], [5, 6], "Week: Saturday shows only when used");

    // Graph, on hand-made tracks of one value a week
    let twelve = Array.from({length: 12}, (_, i) => day(i * 7));
    let track = (values, extra = {}) => ({
        className: "Math", classIndex: 0, final: values.at(-1), weekly: values, grades: [], synced: values.map(p => p !== null),
        history: values.map((percent, i) => ({t: twelve[i] + 4 * 24 * 60 * 60 * 1000, percent})).filter(p => p.percent !== null), ...extra
    });
    let kind = (...tracks) => graphSlide(tracks, twelve)?.kind ?? null;
    let rough = [90, 70, 90, 70, 90, 70]; // too bumpy to be steady
    check(kind(track([...rough, 60, 60, 60, 60, 64, 65])), "comeback", "Graph: a rise of 5 is a comeback");
    check(kind(track([...rough, 60, 60, 64.9, 64.9, 64.9, 64.9])), null, "Graph: a rise of 4.9 isn't");
    check(kind(track([90, 60, 90, 90, 80, 90, 90, 90, 90, 89, 88, 84.9])), null, "Graph: a low in the first 3 weeks doesn't count");
    check(kind(track([90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 70, 79])), null, "Graph: a low in the last 2 weeks doesn't count");
    check(kind(track([null, null, null, 60, 62, 64, 66, 68, 70, 72, 74, 76])), null, "Graph: a climb with no higher start isn't a comeback");
    check(kind(track([null, null, null, 78, 78, 79, 80, 80, 80, 80, 80, 82])), "finish", "Graph: up 2 over the last 4 weeks is a strong finish");
    check([79.9, 80].map(final => kind(track([null, null, null, 60, 62, 64, 66, 68, 70, 72, 74, final]))), [null, "finish"], "Graph: a strong finish needs a final of 80");
    check([[85, 82, 82], [85.1, 82, 82]].map(([a, b, c]) => kind(track([95, 70, 95, 95, a, b, b, b, b, b, b, c]))), ["steady", null], "Graph: steady stays within 3 after week four");
    check([79.9, 80].map(p => kind(track(Array(12).fill(p)))), [null, "steady"], "Graph: steady needs a final of 80");
    check(graphSlide([track(Array(12).fill(90))], twelve).settled, "September", "Graph: the month of the fifth week");
    let scores = (...gotten) => ({grades: gotten.map((g, i) => assignment(i, mmdd(i), g, 10))});
    let falling = [95, 94, 93, 92, 91, 90, 88, 86, 84, 82, 80, 78];
    check(kind(track(falling, scores(9, 10, 10, 10, 10, 10))), "run", "Graph: 5 perfect scores in a row");
    check(kind(track(falling, scores(10, 10, 9, 10, 10, 10, 10))), null, "Graph: 4 in a row isn't a run");
    check(graphSlide([track(falling, scores(10, 10, 10, 10, 10, 10))], twelve).run, 6, "Graph: the run's length");
    let bigger = graphSlide([track([...rough, 60, 60, 60, 60, 64, 66]), track([...rough, 60, 60, 60, 60, 64, 70], {classIndex: 1})], twelve);
    check([bigger.classIndex, bigger.change], [1, 10], "Graph: the biggest comeback wins");

    let dips = graphSlide([track([60, 85, 90, 92, 92, 92, 76, 80, 85, 88, 90, 91])], twelve);
    check([dips.low.percent, dips.points.find(p => p.x === dips.low.x).percent], [76, 76], "Graph: the low is marked where it happened, not at an earlier, lower start");
    check(graphSlide([track([...rough, 60, 60, 60, 60, 64, 65], {history: [{t: twelve[0], percent: 90}, {t: twelve[8], percent: 60}, {t: twelve[8] + 1000, percent: 65}]})], twelve).weeks, 1, "Graph: a comeback took at least a week");
    // Weeks without a sync hold the last grade, but nobody saw them
    let seen = (...weeks) => ({synced: Array.from({length: 12}, (_, i) => weeks.includes(i))});
    check([kind(track(Array(12).fill(90), seen(5, 6, 7, 8, 9, 11))), kind(track(Array(12).fill(90), seen(0, 1, 2, 5, 11)))], ["steady", null], "Graph: steady needs syncs in 6 weeks after the fourth");
    let climbed = [null, null, null, 78, 78, 79, 80, 80, 80, 80, 80, 82];
    check([kind(track(climbed, seen(6, 11))), kind(track(climbed, seen(3, 11)))], ["finish", null], "Graph: a strong finish needs a sync as it started");

    // Mover
    let mover = (percent, grades, {weights = [], locked = false} = {}) => {
        let u = userFrom([{at: D(12, 18), locked, classes: [{name: "Math", percent, grades}]}]), c = u.grades["26-27"].S1;
        return moverSlide(makeTracks(u, c, range, weekStarts(c, range), weights, new Set()));
    };
    let work = (id, gotten, possible = 10, extra = {}) => assignment(id, "09/10/2026", gotten, possible, {assignment_name: `Work ${id}`, ...extra});
    let early = [work(1, 10), ...Array.from({length: 18}, (_, i) => work(i + 2, 8)), work(20, 95, 100)];
    check([mover(249 / 290 * 100, early).name, mover(249 / 290 * 100, early).change], ["Work 20", 4.8], "Mover: a big test beats an early perfect homework");
    check(mover(90, early), null, "Mover: nothing when the weights don't give the real final");
    check([mover(80.5, [work(1, 80.5, 100)]), mover(81, [work(1, 80, 100), work(2, 82, 100)])?.change, mover(80.4, [work(1, 80, 100), work(2, 80.8, 100)])], [null, 1, null],
        "Mover: needs other work to compare with, and at least half a point");
    let points = {className: "Math", hasWeights: false, weights: {}};
    check(mover(false, early, {locked: true, weights: [points]}).name, "Work 20", "Mover: works on a locked final");
    let categories = {className: "Math", hasWeights: true, weights: {Tests: 80, Homework: 20}};
    check(mover(87, [work(1, 10), work(2, 5), work(3, 90, 100, {category: "Tests"}), work(4, 90, 100, {category: "Tests"}), work(5, 0, 10, {exclude: true})], {weights: [categories]})?.name, "Work 1",
        "Mover: weighs categories, and skips excluded work");

    // Race
    let lane = (final, classIndex, before = final - 1) => track([...Array(11).fill(before), final], {classIndex, className: `Class ${classIndex}`});
    check(raceSlide([lane(90, 0), lane(91, 1)], twelve), null, "Race: needs 3 classes");
    let late = (i) => track([...Array(7).fill(null), 90, 90, 90, 90, 90], {classIndex: i});
    check(raceSlide([late(0), late(1), late(2)], twelve), null, "Race: needs 6 weeks of grades");
    check(raceSlide([0, 1, 2].map(i => ({...lane(90 + i, i), ...seen(0, 11)})), twelve), null, "Race: weeks nobody synced don't count");
    check(raceSlide([lane(95, 0), lane(95, 1), lane(90, 2)], twelve).winners, [0, 1], "Race: a tie has two winners");
    check(raceSlide([80, 81, 82, 83, 84, 85, 86, 87, 88].map((p, i) => lane(p, i)), twelve).lanes.map(l => l.classIndex), [1, 2, 3, 4, 5, 6, 7, 8], "Race: the 8 highest");
    let lead = (week) => [track([...Array(week).fill(80), ...Array(12 - week).fill(95)], {className: "Late", classIndex: 0}), track(Array(12).fill(90), {className: "Early", classIndex: 1}), lane(70, 2)];
    check([raceSlide(lead(9), twelve).passed, raceSlide(lead(8), twelve).passed], ["Early", null], "Race: a pass counts only in the last 3 weeks");
    check(raceSlide(lead(11).map(t => ({...t, ...seen(0, 1, 2, 3, 4, 5, 11)})), twelve).passed, null, "Race: and only if a sync saw it");

    // Tracks
    let left = (names, change = () => {}, nonAcademic = []) => {
        let u = userFrom([{at: D(9, 1), classes: names.map(name => ({name, percent: 95.04, grades: [assignment(1, "08/31/2026", 9, 10)]}))}]), c = u.grades["26-27"].S1;
        change(c);
        return makeTracks(u, c, range, weekStarts(c, range), [], new Set(nonAcademic)).map(t => [t.classIndex, t.final]);
    };
    check(left(["Math", "PE", "Art"], () => {}, ["PE"]), [[0, 95], [2, 95]], "Tracks: non-academic classes are left out, and finals are rounded");
    check(left(["Math", "Art"], c => c[0].overall_percent = false), [[1, 95]], "Tracks: a class with no final is left out");
    check(left(["Study Hall", "Math", "Study Hall"]), [[1, 95]], "Tracks: classes sharing a name are left out");
}

function testTypes(check) {
    let DAY = 24 * 60 * 60 * 1000;
    let weeks = Array.from({length: 12}, (_, i) => new Date(2026, 7, 10 + i * 7).getTime());
    let track = (weekly, classIndex, extra) => ({className: `Class ${classIndex}`, classIndex, final: weekly.at(-1), weekly, grades: [], synced: weekly.map(p => p !== null), history: [], ...extra});
    let bumpy = (even, odd, last = odd) => [even, odd, even, odd, even, odd, even, odd, even, odd, even, last];
    let days = (n) => Array.from({length: n}, (_, i) => new Date(2026, 8, 1 + i).getTime());
    let graded = (perfect, total) => Array.from({length: total}, (_, i) => assignment(i, "09/10/2026", i < perfect ? 10 : 9, 10));
    // Two classes trade the lead, all of them bounce around, and nothing ends higher than it was
    let plain = [bumpy(90, 80), bumpy(80, 90), bumpy(70, 75)];
    let type = ({values = plain, graph = null, synced, ...facts} = {}) => {
        let tracks = values.map((weekly, i) => track(weekly, i, synced && {synced: weekly.map((_, week) => synced.includes(week))}));
        return pickType({graph, race: raceSlide(tracks, weeks), tracks, graded: [], days: [], ...facts});
    };
    check(type(), "juggler", "Type: everyone else is a Juggler");
    check([type({graph: {kind: "comeback"}, days: days(20)}), type({graph: {kind: "run"}})], ["comeback", "juggler"], "Type: a comeback comes before a streak");
    let up = (n) => ({values: [bumpy(90, 80, 80 + n), bumpy(80, 90, 90 + n), bumpy(70, 75, 75 + n)]});
    check([type(up(1.5)), type(up(1.4))], ["finisher", "juggler"], "Type: grades up 1.5 on average over 4 weeks");
    check(type({...up(5), synced: [0, 1, 2, 3, 4, 5, 11]}), "juggler", "Type: not when nobody saw where those weeks began");
    check([type({graded: graded(10, 33)}), type({graded: graded(10, 34)}), type({graded: graded(9, 9)})], ["perfect", "juggler", "juggler"], "Type: 10 perfect scores and 30%");
    let ahead = (n) => ({values: [[...Array(12 - n).fill(80), ...Array(n).fill(90)], bumpy(85, 81), bumpy(70, 75)]});
    check([type(ahead(10)), type(ahead(9))], ["frontrunner", "juggler"], "Type: one class leads 80% of the weeks");
    check(type({...ahead(10), synced: [0, 1, 2, 3, 4, 11]}), "juggler", "Type: counting only the weeks with a sync");
    check([type({days: days(14)}), type({days: days(13)})], ["streak", "juggler"], "Type: 14 days in a row");
    let within = (n) => ({values: [bumpy(90, 88), bumpy(88, 90), bumpy(80, 80 + n)]});
    check([type(within(3)), type(within(3.1))], ["steady", "juggler"], "Type: every class within 3 after week four");

    let range = {start: D(9, 1), end: D(9, 30)};
    let user = {visitDays: [D(9, 2), D(9, 3)], alerts: {lastUpdated: [{timestamp: D(9, 4) + DAY / 2}, {timestamp: D(8, 31)}]}, loggedIn: [D(9, 3) + 1000, D(9, 10), D(9, 30)]};
    check(activeDays(user, range), [D(9, 2), D(9, 3), D(9, 4), D(9, 10)], "Days: visits, syncs and logins inside the semester, once each");
    check([longestStreak(activeDays(user, range)), longestStreak([])], [3, 0], "Days: longest run");
}

function testStory(check) {
    let build = (user, ...nonAcademic) => buildStory(user, "26-27", "S1", new Set(nonAcademic));
    let story = build(full());
    check(Object.keys(story), ["eligible", "term", "semester", "name", "since", "pile", "week", "graph", "mover", "race", "type", "stats"], "Story: its parts");
    check([story.eligible, story.term, story.semester, story.name, story.since], [true, "26-27", "S1", "Alex", "August"], "Story: whose and when");
    check(story.type, {id: "comeback", share: null}, "Story: the type, with no share yet");
    check(story.stats, {assignments: 143, worstWeek: 11, perfect: 27, days: 64, topClass: "Spanish"}, "Story: the stats on the card");
    check(build(full({personalInfo: {}})).name, null, "Story: no first name");
    check(build(full(), "Spanish").stats.topClass, "English", "Story: a non-academic class can't be the top class");

    let thin = build(sparse());
    check([thin.graph, thin.mover, thin.race, thin.pile.count, thin.type.id], [null, null, null, 30, "juggler"], "Story: one sync still gets a pile and a type");
    check([build(tooFew()), build(oneSync(20, false)), build(oneSync(20)).eligible], [{eligible: false, reason: "assignments"}, {eligible: false, reason: "final"}, true], "Story: needs 20 assignments and a final grade");
    check([buildStory(full(), "25-26", "S1"), buildStory(full(), "26-27", "S2")], [null, null], "Story: nothing for a semester that isn't listed or has no grades");

    let down = build(falling());
    let negative = (value) => typeof value === "number" ? value < 0 : value !== null && typeof value === "object" && Object.values(value).some(negative);
    check(story.mover.continues, true, "Story: the big test follows on from the comeback");
    let rarely = userFrom([D(9, 14), D(12, 18)].map((at, i) => ({at, classes: ["A", "B", "C"].map((name, c) => ({name, percent: 88 + c + i * (c === 1 ? 7 : 0.2), grades: Array.from({length: 4 + i * 6}, (_, n) => assignment(c * 100 + n, n < 4 ? "09/10/2026" : "12/10/2026", 9, 10))}))})));
    let quiet = build(rarely);
    check([quiet.graph, quiet.race, quiet.type.id], [null, null, "juggler"], "Story: two syncs a semester prove nothing about the weeks between");
    let late = full();
    delete late.alerts;
    check(build(late).eligible, true, "Story: an account with no sync history still works");
    check([["comeback", "finish"].includes(down.graph?.kind), down.mover, negative(down)], [false, null, false], "Story: falling grades are never pointed out");
    check(build(longNames()).race.lanes[2].className, "AP United States History and Government", "Story: long names come through whole");
    let tied = full();
    tied.grades["26-27"].S1[1].overall_percent = 96.1;
    tied.grades["26-27"].S1[1].grades.push(...Array.from({length: 9}, (_, i) => assignment(900 + i, "12/10/2026", 9, 10)));
    check(build(tied).stats.topClass, "English", "Story: a tie for top class goes to the one with more graded work");
}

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
