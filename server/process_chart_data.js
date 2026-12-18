const {MongoClient} = require("mongodb");
const {
    BETA_DATABASE_NAME,
    STABLE_DATABASE_NAME,
    ARCHIVED_USERS_COLLECTION_NAME,
    CHARTS_COLLECTION_NAME,
    isNotToday
} = require("./dbHelpers");
const {
    _getAllUsers
} = require("./dbClient");

let url = process.argv[2];
let beta = process.argv[3] === "true";

run();

async function run() {
    let time = Date.now();
    let start = time;
    let client = await MongoClient.connect(url);
    console.log(`Connected in ${Date.now() - time}ms!`);
    let db = client.db(beta ? BETA_DATABASE_NAME : STABLE_DATABASE_NAME);

    let data = await db.collection(CHARTS_COLLECTION_NAME).findOne();
    if (!data) {
        data = {lastUpdated: new Date(0)};
    }
    if (!data.updating) {
        await db.collection(CHARTS_COLLECTION_NAME).updateOne({}, {$set: {updating: true}}, {upsert: true});
    } else {
        console.log("Already updating!");
        await client.close();
        return;
    }
    let {uniqueVisitData, weeklyActiveData, monthlyActiveData, schoolActiveData, lastUpdated: lastUpdatedCharts} = data;
    let projection = {
        loggedIn: 1, "alerts.lastUpdated.timestamp": 1, "personalInfo.graduationYear": 1, school: 1, username: 1, visitDays: 1
    };
    let dayStart = Date.parse(new Date().toDateString());
    let query = {
        $or: [
            {
                "alerts.lastUpdated.timestamp": {
                    $gte: lastUpdatedCharts.getTime(), $lt: dayStart
                }
            }, {"loggedIn": {$gt: lastUpdatedCharts.getTime(), $lt: dayStart}},
            {visitDays: {$gte: lastUpdatedCharts.getTime(), $lt: dayStart}}
        ]
    };
    // All users with new data since lastUpdatedCharts but before today
    let allUsers = (await _getAllUsers(db, projection, query)).data.value
        .concat(await db.collection(ARCHIVED_USERS_COLLECTION_NAME).find(query, {projection: projection}).toArray());
    console.log(`${allUsers.length} users!`);

    time = Date.now();
    // A login or a sync means a visit that day, so days before visitDays existed get a lower bound
    let visitFrom = uniqueVisitData ? lastUpdatedCharts.getTime() : 0;
    let visitUsers = allUsers;
    if (!uniqueVisitData) {
        let visitQuery = {$or: [{"alerts.lastUpdated.timestamp": {$lt: dayStart}}, {loggedIn: {$lt: dayStart}}]};
        visitUsers = (await _getAllUsers(db, projection, visitQuery)).data.value
            .concat(await db.collection(ARCHIVED_USERS_COLLECTION_NAME).find(visitQuery, {projection: projection}).toArray());
    }
    let uniqueVisitCounts = new Map((uniqueVisitData ?? []).map(d => [d.x.getTime(), d.y]));
    for (let user of visitUsers) {
        let tracked = (user.visitDays ?? []).filter(t => t >= visitFrom && t < dayStart);
        let days = new Set([...user.loggedIn ?? [], ...user.alerts?.lastUpdated?.map(d => d.timestamp) ?? [], ...tracked]
            .filter(t => t >= visitFrom && t < dayStart).map(t => {
                let date = new Date(t);
                return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
            }));
        for (let day of days) {
            uniqueVisitCounts.set(day, (uniqueVisitCounts.get(day) ?? 0) + 1);
        }
    }
    uniqueVisitData = [...uniqueVisitCounts].sort((a, b) => a[0] - b[0]).map(([x, y]) => ({x: new Date(x), y: y}));
    console.log(`Calculated unique visit data in ${Date.now() - time}ms!`);

    time = Date.now();
    let toDay = t => {
        let date = new Date(t);
        return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    };
    let toSeries = counts => [...counts].sort((a, b) => a[0] - b[0]).map(([x, y]) => ({x: new Date(x), y: y}));
    // Users active in the 7 and 30 days up to each day, from the same signals as Active Users, and the 30 by school
    // (BASIS left out). Charts without these get them backfilled from all history once
    let rollingFrom = weeklyActiveData && monthlyActiveData && schoolActiveData ? lastUpdatedCharts.getTime() : 0;
    let rollingWindow = new Date(rollingFrom).setDate(new Date(rollingFrom).getDate() - 29);
    let rollingQuery = {
        $or: [
            {"alerts.lastUpdated.timestamp": {$gte: rollingWindow, $lt: dayStart}},
            {loggedIn: {$gte: rollingWindow, $lt: dayStart}},
            {visitDays: {$gte: rollingWindow, $lt: dayStart}}
        ]
    };
    let rollingUsers = (await _getAllUsers(db, projection, rollingQuery)).data.value
        .concat(await db.collection(ARCHIVED_USERS_COLLECTION_NAME).find(rollingQuery, {projection: projection}).toArray());
    let weeklyCounts = new Map((rollingFrom ? weeklyActiveData : []).map(d => [d.x.getTime(), d.y]));
    let monthlyCounts = new Map((rollingFrom ? monthlyActiveData : []).map(d => [d.x.getTime(), d.y]));
    let schoolCounts = new Map((rollingFrom ? schoolActiveData : []).map(d => [d.x.getTime(), d.y]));
    for (let user of rollingUsers) {
        let days = new Set([...user.loggedIn ?? [], ...user.alerts?.lastUpdated?.map(d => d.timestamp) ?? [], ...user.visitDays ?? []]
            .filter(t => t >= rollingWindow && t < dayStart).map(toDay));
        let week = new Set();
        let month = new Set();
        for (let day of days) {
            let date = new Date(day);
            for (let i = 0; i < 30; i++) {
                let d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + i).getTime();
                if (d < rollingFrom || d >= dayStart) continue;
                month.add(d);
                if (i < 7) week.add(d);
            }
        }
        week.forEach(d => weeklyCounts.set(d, (weeklyCounts.get(d) ?? 0) + 1));
        month.forEach(d => monthlyCounts.set(d, (monthlyCounts.get(d) ?? 0) + 1));
        if (user.school === "basis") continue;
        month.forEach(d => {
            let counts = schoolCounts.get(d) ?? {};
            counts[user.school] = (counts[user.school] ?? 0) + 1;
            schoolCounts.set(d, counts);
        });
    }
    weeklyActiveData = toSeries(weeklyCounts);
    monthlyActiveData = toSeries(monthlyCounts);
    schoolActiveData = toSeries(schoolCounts);
    console.log(`Calculated weekly, monthly and school active data in ${Date.now() - time}ms!`);

    time = Date.now();
    let actualAllUsers = (await _getAllUsers(db, {"loggedIn": 1, 'personalInfo.graduationYear': 1}, {"alerts.lastUpdated": {$not: {$size: 0}}})).data.value
        .concat(await db.collection(ARCHIVED_USERS_COLLECTION_NAME).find({"alerts.lastUpdated": {$not: {$size: 0}}}, {projection: {"loggedIn": 1, 'personalInfo.graduationYear': 1}}).toArray());

    // Might be workaround for this, but I can't figure it out at the moment
    let userData = uniqueVisitData.map(t => ({
        x: t.x, y: actualAllUsers.filter(u => {
            return Date.parse(new Date(u.loggedIn[0]).toDateString()) <= t.x.getTime();
        }).map(u => getGradYear(u.personalInfo?.graduationYear ?? null, t.x)).reduce((a, b) => {
            if (a[b]) {
                a[b]++;
            } else {
                a[b] = 1;
            }
            return a;
        }, {
            "Freshman": 0,
            "Sophomore": 0,
            "Junior": 0,
            "Senior": 0,
            "Graduate": 0,
            "Other": 0,
            "Unknown": 0
        })
    }));
    console.log(`Calculated user data in ${Date.now() - time}ms!`);

    lastUpdatedCharts = new Date(dayStart);

    let value = {
        uniqueVisitData: uniqueVisitData,
        weeklyActiveData: weeklyActiveData,
        monthlyActiveData: monthlyActiveData,
        schoolActiveData: schoolActiveData,
        userData: userData,
        lastUpdated: lastUpdatedCharts
    };

    let dropped = ["updating", "visitsTrackedFrom", "loginData", "uniqueLoginData", "syncData", "uniqueSyncData", "gradesPostedData", "schoolData"];
    await db.collection(CHARTS_COLLECTION_NAME).updateOne({}, {$set: value, $unset: Object.fromEntries(dropped.map(k => [k, ""]))}, {upsert: true});
    console.log(`Finished in ${Date.now() - start}ms!`);
    // The open MongoClient keeps the event loop alive, so without this the forked process never
    // exits. getChartData forks one whenever the data is stale, so they accumulate.
    await client.close();
}

function getGradYear(year, today = null) {
    if (year === null) {
        return "Unknown";
    }
    if (today === null) {
        today = new Date();
    }
    let seniorYear = today.getFullYear() + (today.getMonth() > 4 ? 1 : 0);
    let hsYear = seniorYear - year + 4;
    if (hsYear === 1) {
        return "Freshman";
    } else if (hsYear === 2) {
        return "Sophomore";
    } else if (hsYear === 3) {
        return "Junior";
    } else if (hsYear === 4) {
        return "Senior";
    } else if (hsYear > 4) {
        return "Graduate";
    } else {
        return "Other";
    }
}
