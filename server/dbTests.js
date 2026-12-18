const db = require("./dbClient");
const _ = require("lodash");
const assert = require("assert");
const {deviceOf} = require("./middleware");

let passCount = 0;
let runCount = 0;

module.exports = {
    runAll: async () => {
        await db.config(null, null, null, true);
        await db.clearTestDatabase();
        let functions = Object.values(module.exports).slice(1);
        passCount = 0;
        runCount = 0;
        for (let func of functions) {
            await func();
        }
        await db.config(); // This just sets testing to false
        return passCount === runCount;
    }, testInit: async () => {
        let result = await db.init();
        customAssert(result, {success: true, data: {}}, "init");
    }, testUserFunctions: async () => {
        let now = new Date();
        let username = randomString(16);
        let password = randomString(1).toUpperCase() + randomString(5).toLowerCase() + randomInt(3);
        let [firstName, lastName] = [randomString(8), randomString(8)];
        let graduationYear = now.getFullYear();
        let schoolUsername = firstName + "." + lastName + graduationYear.toString().slice(2) + "@bcp.org";
        schoolUsername = schoolUsername.toLowerCase();
        let school = "bellarmine";

        customAssert(await db.addUser(school, username, password, schoolUsername, false), {
            success: true,
            data: {message: "User Created"}
        }, "User created");
        customAssert((await db.userExists({username: username})).success, true, "User exists with username");
        customAssert((await db.userExists({schoolUsername: schoolUsername})).success, true, "User exists with schoolUsername");
        customAssert((await db.userExists({username, schoolUsername})).success, true, "User exists with both");
        customAssert((await db.getUser(username, {})).success, true, "Get user");
        // Every key a new user is made with must survive the startup cleanup
        await db.removeUnknownAppearanceKeys();
        customAssert((await db.getUser(username, {appearance: 1})).data.value.appearance,
            require("./dbHelpers").appearanceDefaults, "Startup cleanup keeps known appearance keys");
        customAssert((await db.archiveUser(username)).success, true, "Archive user");
        customAssert((await db.userExists({username})).success, false, "Archived user no longer exists");
        customAssert((await db.unArchiveUser(username)).success, true, "Unarchive user");
        customAssert((await db.userExists({username})).success, true, "Unarchived user exists again");
        customAssert((await db.userArchived({username})).success, false, "Unarchived user left the archive");
        customAssert((await db.removeUser("")).success, false, "Invalid user removal");
        customAssert((await db.removeUser(username)).success, true, "Valid user removal");
    }, testSyncPeriod: async () => {
        const {effectiveSyncPeriod, minSyncPeriod, nextSyncWhen, defaultSyncPeriod} = require("./dbHelpers");
        const free = [];
        customAssert(effectiveSyncPeriod(free, defaultSyncPeriod), defaultSyncPeriod, "Sync period default");
        customAssert(effectiveSyncPeriod(free, 15 * 60 * 1000), minSyncPeriod(free), "Sync period floors at plan minimum");
        customAssert(effectiveSyncPeriod(free, 24 * 60 * 60 * 1000), 24 * 60 * 60 * 1000, "Sync period honors longer choice");
        customAssert(effectiveSyncPeriod(free, undefined), minSyncPeriod(free), "Sync period without a setting");
        customAssert(nextSyncWhen(0, free), minSyncPeriod(free), "Server allowance ignores syncPeriod");
    }, testBetaKeyFunctions: async () => {
        let res = await db.addBetaKey();
        customAssert(res.success, true, "Add beta key");
        let betaKey = res.data.value.betaKey;
        customAssert((await db.betaKeyExists(betaKey)).success, true, "Beta key exists");
        customAssert((await db.betaKeyExists({$ne: null})).success, false, "A beta key must be a string");
        customAssert(await db.getBetaKey(betaKey), {
            success: true,
            data: {value: {betaKey: betaKey, claimed: false, claimedBy: ""}}
        }, "Get beta key");
        let username = randomString(8).toLowerCase();
        customAssert((await db.claimBetaKey(betaKey, username)).success, true, "Beta key claiming");
        customAssert(await db.getBetaKey(betaKey), {
            success: true,
            data: {value: {betaKey: betaKey, claimed: true, claimedBy: username}}
        }, "Get claimed beta key");
        customAssert((await db.removeBetaKey("")).success, false, "Invalid beta key removal");
        await db.removeBetaKey(betaKey);
        customAssert((await db.betaKeyExists(betaKey)).success, false, "Valid beta key removal");
    }, testClassesFunctions: async () => {
        await db.addUser("bellarmine", "hippityhop", "123ThisIsAPassword", "hippity.hop22@bcp.org", false);
        await db.addUser("bellarmine", "hoppityhip", "123ThisIsAPassword", "hoppity.hip22@bcp.org", false);

        await db.addDbClass("bellarmine", "21-22", "S2", "Science", "Alex Smith");
        await db.addDbClass("bellarmine", "21-22", "S2", "Science", "Alex Smith");
        await db.addDbClass("basis", "21-22", "S2", "Science", "Alex Smith");
        await db.addDbClass("bellarmine", "21-22", "S2", "Science", "Bob Jones");
        await db.addDbClass("bellarmine", "21-22", "S2", "Math", "Sally G");

        customAssert(Object.keys((await db.getAllClassData("bellarmine", "21-22", "S2")).data.classData), ["Science", "Math"], "Add db classes");
        customAssert(Object.keys((await db.getAllClassData("basis", "21-22", "S2")).data.classData), ["Science"], "Add db classes");

        await db.addWeightsSuggestion("hippityhop", "21-22", "S2", "Science", "Alex Smith", true, {"Tests": 100});
        await db.addWeightsSuggestion("hoppityhip", "21-22", "S2", "Science", "Alex Smith", true, {"Tests": 100});
        await db.addWeightsSuggestion("hoppityhip", "21-22", "S2", "Science", "Bob Jones", true, {"Projects": 100});
        await db.addWeightsSuggestion("hoppityhip", "21-22", "S2", "Math", "Sally G", true, {"Quizzes": 100});
        await db.addWeightsSuggestion("hoppityhip", "21-22", "S2", "Math", "Sally G", true, {"Sleep": 100});

        console.log(await db.getMostRecentTermDataInClassDb("bellarmine"));
        customAssert((await db.dbContainsSemester("bellarmine", "21-22", "S2")).success, true, "Valid contained semester");
        customAssert((await db.dbContainsSemester("bellarmine", "21-22", "S1")).success, false, "Invalid contained semester");
        customAssert((await db.dbContainsClass("bellarmine", "21-22", "S2", "Math", "Sally G")).success, true, "Valid contained class");
        customAssert((await db.dbContainsClass("bellarmine", "21-22", "S2", "Math", "Joel J")).success, false, "Invalid contained class");
    }, testDeviceOf: async () => {
        // A phone that reads as a desktop keeps the effects running on it, and a desktop that
        // reads as a phone loses them, so the two headers this picks between are worth pinning
        let req = (ua, hint) => ({get: header => header === "user-agent" ? ua : hint});
        let iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
        let android = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36";
        let windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36";
        let mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15";
        customAssert(deviceOf(req(iphone)), {os: "ios", mobile: true, key: "ios-mobile"}, "iPhone");
        customAssert(deviceOf(req(android, "?1")), {os: "android", mobile: true, key: "android-mobile"}, "Android");
        customAssert(deviceOf(req(windows, "?0")), {os: "windows", mobile: false, key: "windows"}, "Windows");
        customAssert(deviceOf(req(mac)), {os: "macos", mobile: false, key: "macos"}, "Mac with no hint");
        // The hint is the browser answering the question, so it beats anything read off the string
        customAssert(deviceOf(req(android, "?0")), {os: "android", mobile: false, key: "android"}, "Android asking for the desktop site");
        customAssert(deviceOf(req("")), {os: "other", mobile: false, key: "other"}, "No User-Agent at all");
    }, testSocketMalformedPayload: async () => {
        // A handler that throws on a bad payload is an unhandled rejection, which kills the process
        let handlers = {};
        let socket = {on: (event, fn) => handlers[event] = fn, onAny: () => {}, request: {user: {username: "x"}, headers: {}}};
        require("./socket").setupSocket(socket);
        let rejections = 0;
        let count = () => rejections++;
        process.on("unhandledRejection", count);
        handlers["settings-change"]({unknownKey: 1});
        handlers["settings-change"](null);
        handlers["start-update"](undefined);
        await new Promise(resolve => setTimeout(resolve, 100));
        process.off("unhandledRejection", count);
        customAssert(rejections, 0, "Malformed socket payloads do not crash the server");
    }, testScraperQueuePositions: async () => {
        // Only waiting users hear their place in line, never the one whose sync is running
        const {ScraperAutoQueue} = require("./data_structures/queue/scraper_auto_queue");
        let queue = new ScraperAutoQueue();
        let heard = {a: [], b: [], c: []};
        let release;
        let gate = new Promise(resolve => release = resolve);
        queue.enqueue(() => gate, m => heard.a.push(m.message));
        queue.enqueue(async () => {}, m => heard.b.push(m.message));
        queue.enqueue(async () => {}, m => heard.c.push(m.message));
        customAssert(heard, {
            a: [],
            b: ["Waiting in queue. You are next in line."],
            c: ["Waiting in queue. You are number 2 in line."]
        }, "Queue positions go to the waiting users");
        release();
        await new Promise(resolve => setTimeout(resolve, 50));
        customAssert(heard.c[1], "Waiting in queue. You are next in line.", "Queue moves up when a sync finishes");
    }, testEmitToRoomRetry: async () => {
        // A user whose room isn't ready on the first try (mid-reload) must still get the message
        const socketManager = require("./socketManager");
        let rooms = new Map();
        let sent = [];
        socketManager.setIo({sockets: {adapter: {rooms}}, to: () => ({emit: (event) => sent.push(event)})});
        socketManager.emitToRoom("late", "hello");
        rooms.set("late", new Set());
        await new Promise(resolve => setTimeout(resolve, 1600));
        socketManager.setIo(undefined);
        customAssert(sent, ["hello"], "Message sent after the room appears on a retry");
    }, testNonNumericPointsGotten: async () => {
        let grade = (points_gotten) => ({
            date: "10/01/2025", category: "Tests", assignment_name: "Test 1", exclude: false,
            points_possible: 10, points_gotten, grade_percent: false, psaid: 1, late: false, missing: false
        });
        let res = require("./dbHelpers").processClasses([{
            extension_version: "1.7.3", class_name: "Math", teacher_name: "Sally G", overall_percent: 95,
            overall_letter: "A", student_id: "1", section_id: "2", ps_locked: false,
            grades: [grade(null), grade("9"), grade(NaN), grade(9)]
        }]);
        customAssert(res.success, true, "A non-numeric points_gotten doesn't reject the sync");
        customAssert(res.data.value[0].grades.map(g => g.points_gotten), [false, false, false, 9], "Non-numeric points_gotten become ungraded");
        let texts = require("./dbHelpers").processClasses([{
            extension_version: "1.7.3", class_name: "Math", teacher_name: "Sally G", overall_percent: 95,
            overall_letter: "A", student_id: "1", section_id: "2", ps_locked: false,
            grades: [{...grade(9), description: "<p>Read ch. 3</p>", comment: "Nice"}, grade(9), {...grade(9), description: false, comment: 5}]
        }]).data.value[0].grades.map(g => [g.description, g.comment]);
        customAssert(texts, [["<p>Read ch. 3</p>", "Nice"], [false, false], [false, false]], "Description and comment are kept, and anything else is false");
    }, testExtensionSchools: async () => {
        let {usesExtension, skipsServerSync, processClasses} = require("./dbHelpers");
        customAssert(["bellarmine", "ndsj", "basis"].map(school => usesExtension({school})), [true, false, false], "Only Bellarmine syncs with the extension");
        customAssert(["bellarmine", "ndsj"].map(school => skipsServerSync({school})), [true, false], "Only Bellarmine skips the server sync at login");
        let letter = (overall_letter) => processClasses([{
            extension_version: "1.8.0", class_name: "Math", teacher_name: "Sally G", overall_percent: 95,
            overall_letter, student_id: "1", section_id: "2", ps_locked: false, grades: []
        }]).data.value?.[0].overall_letter;
        customAssert([letter("A-"), letter("NP"), letter("INC"), letter("E"), letter("NG"), letter(false)], ["A-", "NP", "INC", false, false, false], "An unknown letter grade counts as none instead of failing the sync");
    }, testHistoryVersion: async () => {
        let {needsHistorySync} = require("./dbHelpers");
        customAssert(needsHistorySync({school: "ndsj"}), true, "NDSJ reruns the past-years sync after its fix");
        customAssert(needsHistorySync({school: "ndsj", historyVersion: 1}), false, "Once is enough");
        customAssert(needsHistorySync({school: "bellarmine"}), false, "Other schools don't rerun it");
    }, testSplitPastSemester: async () => {
        let {splitPastSemester} = require("./dbHelpers");
        let a = (psaid, date) => ({psaid, date});
        let s1 = [
            {class_name: "Art", overall_percent: 90, overall_letter: "A-", grades: [a(1, "12/10/2024")]},
            {class_name: "Math", overall_percent: 88, overall_letter: "B+", grades: [a(2, "01/21/2025"), a(3, "01/22/2025"), a(4, "03/01/2025")]},
            {class_name: "English", overall_percent: 95, overall_letter: "A", teacher_name: "T", grades: [a(5, "09/01/2024"), a(6, "02/01/2025")]}
        ];
        let s2 = [{class_name: "Math", overall_percent: 91, overall_letter: "A-", grades: [a(4, "03/01/2025")]}];
        let {s1: fall, s2: spring, moved} = splitPastSemester(s1, s2, "2025-01-21");
        customAssert(fall.map(c => c.grades.map(g => g.psaid)), [[1], [2], [5]], "Fall keeps work due on or before its last day");
        customAssert(spring.map(c => [c.class_name, c.overall_percent, c.grades.map(g => g.psaid)]),
            [["Math", 91, [4, 3]], ["English", false, [6]]], "Spring gets the rest once, with no made-up grade for a class it lacked");
        customAssert([moved, spring[1].teacher_name, s1[1].grades.length], [3, "T", 3], "It counts what moved and leaves its input alone");
    }, testExperimentsOptIn: async () => {
        const helpers = require("./dbHelpers");
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}28@bcp.org`.toLowerCase(), false);
        let features = async () => (await db.getUser(username, {betaFeatures: 1})).data.value.betaFeatures;
        helpers.betaFeatureKeys.push("testOne");
        helpers.betaFeatureSchoolRestrictions.testOne = ["bellarmine"];
        try {
            await db.leaveBeta(username);
            await db.initUser(username);
            customAssert(await features(), {active: false}, "Boot leaves Experiments off for someone who left them");
            await db.joinBeta(username, "bellarmine");
            customAssert((await features()).testOne, true, "Joining Experiments turns every Experiment on");
            await db.updateBetaFeatures(username, "bellarmine", []);
            await db.initUser(username);
            customAssert((await features()).testOne, false, "Boot keeps an Experiment someone turned off");
            helpers.betaFeatureKeys.push("testTwo");
            helpers.betaFeatureSchoolRestrictions.testTwo = ["bellarmine"];
            await db.initUser(username);
            let after = await features();
            customAssert([after.testOne, after.testTwo], [false, true], "Boot turns a new Experiment on and leaves the turned-off one off");
        } finally {
            helpers.betaFeatureKeys.length = 0;
            delete helpers.betaFeatureSchoolRestrictions.testOne;
            delete helpers.betaFeatureSchoolRestrictions.testTwo;
            await db.removeUser(username);
        }
    }, testPromoThemes: async () => {
        let {Constants} = require("./enums");
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, undefined, undefined, "evergreen")).success, true, "A promo theme is free before the promo ends");
        customAssert((await db.setTheme(username, "light", undefined, undefined, undefined, undefined, undefined, "candy-cane")).success, true, "Both promo themes are free");
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, undefined, undefined, "tokyo-night")).success, true, "Tokyo Night is free");
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, undefined, undefined, "midnight-blue")).success, true, "Former Plus themes are free");
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, "blueprint")).success, true, "Former Plus backgrounds are free");
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, undefined, undefined, "nord")).success, false, "Premium themes still need Premium");
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, "christmas")).success, true, "A promo background is free before the promo ends");
        let now = Date.now;
        Date.now = () => Constants.themes.names.promoUntil;
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, undefined, undefined, "evergreen")).success, false, "A promo theme needs Premium after the promo");
        customAssert(Constants.themes.names.premium.includes("candy-cane") && Constants.themes.names.promo.length === 0, true, "Promo themes are Premium after the promo");
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, undefined, undefined, "tokyo-night")).success, true, "Tokyo Night stays free");
        customAssert((await db.setTheme(username, "dark", undefined, undefined, undefined, undefined, "winter")).success, false, "A promo background needs Premium after the promo");
        Date.now = now;
        await db.removeUser(username);
    }, testSeenBadge: async () => {
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        customAssert((await db.getUser(username, {seenBadges: 1})).data.value.seenBadges, undefined, "A new user has seen no badges");
        await db.markBadgeSeen(username, "test-badge");
        await db.markBadgeSeen(username, "test-badge");
        customAssert((await db.getUser(username, {seenBadges: 1})).data.value.seenBadges, ["test-badge"], "A seen badge is saved once");
        await db.removeUser(username);
    }, testComputeWrapped: async () => {
        let at = (m, d, h = 12) => new Date(2026, m, d, h).getTime();
        let grade = (gotten, possible, exclude = false) => ({points_gotten: gotten, points_possible: possible, exclude});
        let user = {
            visitDays: [Date.parse(new Date(at(9, 22)).toDateString()), Date.parse(new Date(at(9, 23)).toDateString())],
            alerts: {lastUpdated: [at(8, 1, 8), at(8, 2, 23), at(8, 3), at(9, 21), at(11, 25)].map(timestamp => ({timestamp}))},
            loggedIn: [at(7, 1), at(8, 2, 9)],
            grades: {"26-27": {S1: [
                {class_name: "Math", overall_percent: 97.2, overall_letter: "A+", grades: [grade(10, 10), grade(11, 10), grade(9, 10), grade(0, 0), grade(false, 10)]},
                {class_name: "English", overall_percent: 97.2, overall_letter: "A+", grades: [grade(5, 5), grade(5, 5, true)]},
                {class_name: "Art", overall_percent: false, overall_letter: false, grades: []},
                {class_name: "Health", nonAcademic: true, overall_percent: 100, overall_letter: "A+", grades: [grade(10, 10), grade(10, 10), grade(10, 10)]},
                {class_name: "JV Football", overall_percent: 100, overall_letter: "A+", grades: []}
            ]}}
        };
        let w = require("./dbHelpers").computeWrapped(user, "26-27", "S1", at(11, 18));
        customAssert([w.accountCreated, w.accountCreatedBefore], [at(7, 1), false], "Member since is the first login");
        let old = require("./dbHelpers").computeWrapped({...user, loggedIn: [Date.UTC(2019, 11, 4)]}, "26-27", "S1", at(11, 18));
        customAssert([old.accountCreated, old.accountCreatedBefore], [require("./dbHelpers").loginsTrackedFrom, true], "A first login from before logins were listed is only a bound");
        customAssert(w.daysActive, 6, "Active days merge visits, syncs and logins inside the semester");
        customAssert(require("./dbHelpers").computeWrapped(user, "26-27", "S1", at(11, 26)).daysActive, 7, "Usage keeps counting after the semester ends");
        let late = {...user, visitDays: [...user.visitDays, ...[28, 30].map(d => Date.parse(new Date(at(11, d)).toDateString()))]};
        customAssert(require("./dbHelpers").computeWrapped(late, "26-27", "S1", at(11, 31)).daysActive, 7, "The drop day and after don't count");
        customAssert(w.longestStreak, 3, "Longest streak counts consecutive days");
        customAssert([w.perfectScores, w.gradedAssignments], [6, 7], "Perfect scores skip 0-point, ungraded and excluded");
        customAssert(w.classes.map(c => c.className), ["Math", "English"], "Non-academic and ungraded classes aren't quiz choices");
        customAssert(w.bestClass, {className: "Math", index: 0}, "A tie for best class goes to the one with more graded work");
        customAssert(require("./dbHelpers").computeWrapped(user, "18-19", "S1"), null, "No Wrapped outside a configured semester");
        let frozen = require("./dbHelpers").computeWrapped({...user, wrapped: {"26-27S1": {accountCreated: 1, daysActive: 99, longestStreak: 9, ranks: null}}}, "26-27", "S1");
        customAssert([frozen.daysActive, frozen.longestStreak, frozen.perfectScores], [99, 9, 6], "Saved usage is used as is, grade stats are recomputed");
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        customAssert((await db.getWrapped(username, "26-27", "S1")).data.value, undefined, "No Recap for a semester without grades");
        await db.removeUser(username);
    }, testWrappedRanks: async () => {
        let {wrappedSemesters} = require("./dbHelpers");
        let today = Date.parse(new Date().toDateString());
        wrappedSemesters["00-01"] = {S1: {start: today - 7 * 24 * 60 * 60 * 1000, drop: today + 24 * 60 * 60 * 1000}};
        let now = Date.now;
        let afterDrop = () => now() + 24 * 60 * 60 * 1000;
        let make = async () => {
            let username = randomString(16).toLowerCase();
            await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
            await db.recordVisit(username);
            return username;
        };
        let active = await make();
        let archived = await make();
        await db.archiveUser(archived);
        let handlers = {};
        require("./socket").setupSocket({on: (event, fn) => handlers[event] = fn, onAny: () => {}, request: {user: {username: active}, headers: {}}});
        await handlers["start-update-from-user"]({
            term: "00-01", semester: "S1", grades: [{
                extension_version: "1.7.3", class_name: "Math", teacher_name: "Sally G", overall_percent: 95,
                overall_letter: "A", student_id: "1", section_id: "2", ps_locked: false, grades: [{
                    date: "10/01/2000", category: "Tests", assignment_name: "Test 1", exclude: false,
                    points_possible: 10, points_gotten: 9, grade_percent: 90, psaid: 1, late: false, missing: false
                }]
            }]
        });
        Date.now = afterDrop;
        customAssert((await db.getWrapped(active, "00-01", "S1")).data.value, undefined, "Nothing until the semester is built");
        await db.buildWrapped();
        let first = (await db.getWrapped(active, "00-01", "S1")).data.value;
        customAssert(first.ranks.days, {place: 1, tied: true}, "Archived users count toward ranks");
        await db.removeUserFromArchive(archived);
        let saved = (await db.getUser(active, {wrapped: 1})).data.value.wrapped["00-01S1"];
        customAssert(saved, {accountCreated: first.accountCreated, accountCreatedBefore: false, daysActive: 1, longestStreak: 1, ranks: first.ranks}, "Usage and ranks are saved to the user after the drop");
        customAssert((await db.getWrapped(active, "00-01", "S1")).data.value, first, "A saved Recap reads back the same");
        let idle = randomString(16).toLowerCase();
        await db.addUser("bellarmine", idle, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        Date.now = now;
        await db.updateGradesFromUser(idle, {term: "00-01", semester: "S1", grades: [{
            extension_version: "1.7.3", class_name: "Math", teacher_name: "Sally G", overall_percent: 95,
            overall_letter: "A", student_id: "1", section_id: "2", ps_locked: false, grades: [{
                date: "10/01/2000", category: "Tests", assignment_name: "Test 1", exclude: false,
                points_possible: 10, points_gotten: 9, grade_percent: 90, psaid: 1, late: false, missing: false
            }]
        }]});
        Date.now = afterDrop;
        customAssert((await db.getWrapped(idle, "00-01", "S1")).data.value.daysActive, 0, "Someone with no saved entry in a built semester has no days");
        await db.removeUser(idle);
        Date.now = now;
        delete wrappedSemesters["00-01"];
        await db.removeUser(active);
    }, testConcurrentUploads: async () => {
        // Two tabs uploading the same scrape at once must only spend, and record, one sync
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        let upload = {
            term: "25-26", semester: "S1", grades: [{
                extension_version: "1.7.3", class_name: "Math", teacher_name: "Sally G", overall_percent: 95,
                overall_letter: "A", student_id: "1", section_id: "2", ps_locked: false, grades: [{
                    date: "10/01/2025", category: "Tests", assignment_name: "Test 1", exclude: false,
                    points_possible: 10, points_gotten: 9, grade_percent: 90, psaid: 1, late: false, missing: false
                }]
            }]
        };
        let handlers = {};
        let socket = {on: (event, fn) => handlers[event] = fn, onAny: () => {}, request: {user: {username}, headers: {}}};
        require("./socket").setupSocket(socket);
        await Promise.all([handlers["start-update-from-user"](upload), handlers["start-update-from-user"](upload)]);
        let lastUpdated = (await db.getUser(username, {"alerts.lastUpdated": 1})).data.value.alerts.lastUpdated;
        customAssert(lastUpdated.length, 1, "Concurrent uploads record one sync");
        await db.removeUser(username);
    }, testResetTokenMustBeString: async () => {
        let username = randomString(16).toLowerCase();
        let schoolUsername = `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", schoolUsername, false);
        let token = (await db.resetPasswordRequest(schoolUsername)).data.token;
        customAssert((await db.checkPasswordResetToken(token)).data.valid, true, "A real reset token is valid");
        customAssert((await db.checkPasswordResetToken({$exists: true})).data.valid, false, "A reset token must be a string");
        customAssert((await db.checkPasswordResetToken({$regex: "^" + token[0]})).data.valid, false, "A reset token can't be a pattern");
        customAssert((await db.resetPasswordRequest(schoolUsername)).success, false, "A second reset request within 5 minutes sends nothing");
        customAssert((await db.checkPasswordResetToken(token)).data.valid, true, "The first reset token still works after a refused request");
        await db.removeUser(username);
    }, testCustomPaletteIsFree: async () => {
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        customAssert((await db.setColorPalette(username, "custom", false)).success, true, "A free user sets a custom palette");
        customAssert((await db.updateCustomColor(username, 0, "#123456")).success, true, "A free user sets a custom class color");
        let donation = {username, platform: "cash", paidValue: 3, receivedValue: 3, dateDonated: Date.now()};
        await db.addDonation(JSON.stringify(donation));
        customAssert((await db.removeDonation(username, 0)).success, true, "Remove the donation");
        customAssert((await db.getUser(username, {"appearance.colorPalette": 1})).data.value.appearance.colorPalette, "custom", "Removing a donation keeps the custom palette");
        await db.removeUser(username);
    }, testChangeSchoolEmail: async () => {
        // Changing to a new, unused school email must work; a taken one must be refused
        let [a, b] = [randomString(16).toLowerCase(), randomString(16).toLowerCase()];
        let email = () => `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase();
        let [emailA, emailB, emailNew] = [email(), email(), email()];
        await db.addUser("bellarmine", a, "123ThisIsAPassword", emailA, false);
        await db.addUser("bellarmine", b, "123ThisIsAPassword", emailB, false);
        customAssert((await db.changeSchoolEmail(a, emailNew)).success, true, "Change to an unused school email");
        customAssert((await db.getUser(a, {schoolUsername: 1})).data.value.schoolUsername, emailNew, "School email was updated");
        customAssert((await db.changeSchoolEmail(a, emailB)).success, false, "Cannot take another user's school email");
        await db.removeUser(a);
        await db.removeUser(b);
    }, testSetGraduationYear: async () => {
        // The settings page posts the year form-encoded, so it arrives as a string
        let username = randomString(16).toLowerCase();
        await db.addUser("basis", username, "123ThisIsAPassword", `ab${String(randomInt(5)).padStart(5, "0")}@basisindependent.com`, false);
        customAssert((await db.setPersonalInfo(username, undefined, undefined, "2027")).success, true, "Numeric string accepted");
        customAssert((await db.getUser(username, {personalInfo: 1})).data.value.personalInfo.graduationYear, 2027, "Stored as a number");
        customAssert((await db.setPersonalInfo(username, undefined, undefined, "20x7")).success, false, "Non-numeric string refused");
        await db.removeUser(username);
    }, testClassListChangeKeepsAddedAssignments: async () => {
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        let course = (name, id) => ({
            extension_version: "1.7.3", class_name: name, teacher_name: "Sally G", overall_percent: 95,
            overall_letter: "A", student_id: "1", section_id: String(id), ps_locked: false, grades: [{
                date: "10/01/2025", category: "Tests", assignment_name: "Test 1", exclude: false,
                points_possible: 10, points_gotten: 9, grade_percent: 90, psaid: id, late: false, missing: false
            }]
        });
        let added = (name) => ({className: name, data: [{
            assignment_name: "Extra credit", date: "10/02/2025", category: "Tests", grade_percent: 100,
            points_gotten: 5, points_possible: 5, exclude: false
        }]});
        customAssert((await db.updateGradesFromUser(username, {term: "25-26", semester: "S1", grades: [course("Math", 1), course("Art", 2)]})).success, true, "First sync");
        customAssert((await db.updateAddedAssignments(username, [added("Math"), added("Art")], "25-26", "S1")).success, true, "Add assignments to both classes");
        customAssert((await db.updateWeightsForClass(username, "25-26", "S1", "Art", true, {Tests: 100}, {})).success, true, "Set custom weights on Art");
        let now = Date.now;
        Date.now = () => now() + 20 * 60 * 1000;
        try {
            customAssert((await db.updateGradesFromUser(username, {term: "25-26", semester: "S1", grades: [course("Biology", 3), course("Math", 1), course("Art", 2)]})).success, true, "Second sync with a class in front");
        } finally {
            Date.now = now;
        }
        let kept = (await db.getUser(username, {addedAssignments: 1})).data.value.addedAssignments["25-26"].S1;
        customAssert(kept.map(c => [c.className, c.data.length]), [["Biology", 0], ["Math", 1], ["Art", 1]], "Added assignments follow their classes");
        let weights = (await db.getUser(username, {weights: 1})).data.value.weights["25-26"].S1;
        customAssert(weights.find(c => c.className === "Art").weights, {Tests: 100}, "Custom weights follow their class");
        await db.removeUser(username);
    }, testWeightsSuggestionRemovesOwnVote: async () => {
        let users = [0, 1, 2].map(() => randomString(16).toLowerCase());
        for (let u of users) {
            await db.addUser("bellarmine", u, "123ThisIsAPassword", `${randomString(8)}.${randomString(8)}22@bcp.org`.toLowerCase(), false);
        }
        let [term, className] = ["zz-" + randomString(6), "Class " + randomString(6)];
        await db.addDbClass("bellarmine", term, "S1", className, "Alex Smith");
        for (let u of users) {
            await db.addWeightsSuggestion(u, term, "S1", className, "Alex Smith", true, {"Tests": 100});
        }
        await db.addWeightsSuggestion(users[0], term, "S1", className, "Alex Smith", true, {"Quizzes": 100});
        let suggestions = (await db.getAllClassData("bellarmine", term, "S1")).data.classData[className]["Alex Smith"].suggestions;
        let votes = (weight) => suggestions.find(x => x.weights[weight] === 100)?.usernames;
        customAssert(votes("Tests"), [users[1], users[2]], "Old suggestion keeps the other voters");
        customAssert(votes("Quizzes"), [users[0]], "New suggestion has the changed vote");
        let other = "Class " + randomString(6);
        await db.addDbClass("bellarmine", term, "S1", other, "Alex Smith");
        await db.addWeightsSuggestion(users[0], term, "S1", other, "Alex Smith", true, {"Quizzes": 100});
        await db.addWeightsSuggestion(users[1], term, "S1", other, "Alex Smith", true, {"Tests": 100});
        await db.addWeightsSuggestion(users[0], term, "S1", other, "Alex Smith", true, {"Tests": 100});
        let switched = (await db.getAllClassData("bellarmine", term, "S1")).data.classData[other]["Alex Smith"].suggestions;
        customAssert(switched.map(x => x.usernames), [[users[1], users[0]]], "Switching to the next suggestion joins it");
        for (let u of users) {
            await db.removeUser(u);
        }
    }, testResetLink: async () => {
        // The link is built from which server this is, never from anything the requester sends
        const {resetLink} = require("./dbHelpers");
        customAssert(resetLink("abc", false), "https://graderoom.me/reset_password?token=abc", "Stable reset links go to stable");
        customAssert(resetLink("abc", true), "https://beta.graderoom.me/reset_password?token=abc", "Beta reset links go to beta");
    }, testSyncChipTutorial: async () => {
        // Only Bellarmine has the sync chip, so its tutorial step starts done everywhere else, even after a reset
        let emails = {bellarmine: () => randomString(8) + "." + randomString(8) + "22@bcp.org", ndsj: () => randomString(8) + "22@ndsj.org"};
        for (let [school, expected] of [["bellarmine", false], ["ndsj", true]]) {
            let username = randomString(16).toLowerCase();
            await db.addUser(school, username, "Abcdef123", emails[school]().toLowerCase(), false);
            let status = () => db.getUser(username, {"alerts.tutorialStatus": 1}).then(r => r.data.value.alerts.tutorialStatus.syncChipSeen);
            customAssert(await status(), expected, `New ${school} user's sync chip step`);
            await db.resetTutorial(username);
            customAssert(await status(), expected, `Reset ${school} user's sync chip step`);
            await db.removeUser(username);
        }
    }, testEditsAt: async () => {
        let username = randomString(16).toLowerCase();
        await db.addUser("bellarmine", username, "Abcdef123", randomString(8) + "." + randomString(8) + "22@bcp.org", false);
        customAssert((await db.getEditsAt(username, "25-26", "S1", ["Art"])).data.value, {}, "No edit stamps yet");
        let at = (await db.stampEdit(username, "25-26", "S1", "Art")).data.value;
        customAssert((await db.getEditsAt(username, "25-26", "S1", ["Art", "Math 1.5"])).data.value, {Art: at}, "Stamp is per class");
        customAssert((await db.stampEdit(username, "25-26", "$x", "Art")).success, false, "Invalid semester refused");
        await db.removeUser(username);
    }
};

// Helpers
function customAssert(value1, value2, testName) {
    try {
        assert(_.isEqual(value1, value2));
        passCount++;
    } catch (e) {
        console.error(`${testName} FAILED`);
        console.log(value1);
        console.log(value2);
    } finally {
        runCount++;
        console.log(`${passCount} tests passed of ${runCount} tests run.`);
    }
}

function randomString(length) {
    let result = "";
    let characters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    let charactersLength = characters.length;
    for (let i = 0; i < length; i++) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return result;
}

function randomInt(length) {
    let result = "";
    let characters = "0123456789";
    let charactersLength = characters.length;
    for (let i = 0; i < length; i++) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return parseInt(result);
}

function randomBool() {
    return Math.floor(Math.random() * 2) === 0;
}

