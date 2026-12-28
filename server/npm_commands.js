const productionEnv = process.env.NODE_ENV === "production";
if (!productionEnv) {
    require("dotenv").config();
}

const scraper = require("./scrape");
const dbClient = require("./dbClient");
const _ = require("lodash");
const fs = require('node:fs');
const LOCAL_DB = "mongodb://127.0.0.1:27017";
const emailSender = require("./emailSender");

let credentials = {};
let emailJson = {}

try {
    fs.writeFileSync("credentials.json", JSON.stringify({
        "school": "",
        "graderoom_username": "",
        "school_username": "",
        "password": "",
        "get_history": false
    }, null, 4), {flag: "wx"});
} catch (_) {}

try {
    fs.writeFileSync("email.json", JSON.stringify({
        "email": "",
    }, null, 4), {flag: "wx"});
} catch (_) {}

credentials = require("../credentials.json");
emailJson = require("../email.json");

if (Object.keys(credentials).length === 0) {
    credentials = {
        "school": "",
        "graderoom_username": "",
        "school_username": "",
        "password": "",
        "get_history": false
    };
}

if (Object.keys(emailJson).length === 0) {
    emailJson = {
        "email": ""
    };
}

module.exports = {
    /**
     * Scrapes grades using data from credentials.json.
     * *For testing purposes only*
     *
     * @returns {Promise<void>}
     */
    external_scrape: async function () {
        let mongoUrl;
        let prod = false;
        if (process.env.NODE_ENV === "production") {
            prod = true;
            mongoUrl = process.env.DB_URL;
        } else {
            mongoUrl = "mongodb://127.0.0.1:27017";
        }
        console.log(mongoUrl);
        await dbClient.config(mongoUrl, prod, process.env.port === "5998");
        let school = credentials["school"];
        let school_username = credentials["school_username"];
        let password = credentials["password"];

        const processor = async (data) => console.log(JSON.stringify(data));
        if (school === "basis") {
            if ([school_username, password].includes("")) throw new Error("Configure credentials.json");
            await scraper.loginAndScrapeGrades(processor, school, school_username, password);
            return;
        }
        let graderoom_username = credentials["graderoom_username"];

        if ([graderoom_username, school_username, password].includes("")) throw new Error("Configure credentials.json");

        let {
            term: oldTerm,
            semester: oldSemester
        } = (await dbClient.getMostRecentTermData(graderoom_username)).data.value;
        let term_data_if_locked = {term: oldTerm, semester: oldSemester};
        let data_if_locked = [];
        if (oldTerm && oldSemester) {
            let user = (await dbClient.getUser(graderoom_username, {[`grades.${oldTerm}.${oldSemester}`]: 1})).data.value;
            data_if_locked = user.grades[oldTerm][oldSemester].map(class_data => _.omit(class_data, ["grades"]));
        } else {
            term_data_if_locked = {};
        }

        let get_history = credentials["get_history"] ? "True" : false;

        await scraper.loginAndScrapeGrades(processor, school, school_username, password, data_if_locked, term_data_if_locked, get_history);
    },
    // Prints how students split across Recap's types. Reads only
    recap_types: async function () {
        let {allSemesters, TYPES} = require("./recap");
        await dbClient.config(productionEnv ? process.env.DB_URL : LOCAL_DB, productionEnv, process.env.port === "5998");
        for (let {school, term, semester} of allSemesters()) {
            let {success, data} = await dbClient.countRecapTypes(school, term, semester);
            if (!success) throw new Error(data.message);
            let {total, counts, tooFewAssignments, noFinal, failed} = data;
            console.log(`\n${school} ${term} ${semester}: ${total} students with a Recap`);
            for (let {id} of TYPES) {
                let count = counts[id] ?? 0;
                console.log(`  ${id.padEnd(12)} ${String(count).padStart(6)}  ${total ? (count / total * 100).toFixed(1) : "0.0"}%`);
            }
            console.log(`  No Recap: ${tooFewAssignments} with too few assignments, ${noFinal} with no final percent, ${failed} failed`);
        }
        process.exit();
    },
    // Makes accounts to try Recap with, on the local database only
    recap_seed: async function () {
        if (productionEnv) throw new Error("Only for the local database");
        const {MongoClient} = require("mongodb");
        const {STABLE_DATABASE_NAME, BETA_DATABASE_NAME} = require("./dbHelpers");
        const fixtures = require("./recapFixtures");
        const password = "Recap1";
        let beta = process.env.port === "5998";
        await dbClient.config(LOCAL_DB, false, beta);
        await dbClient.init();
        let client = await MongoClient.connect(LOCAL_DB);
        for (let [name, fixture] of Object.entries({full: "full", sparse: "sparse", falling: "falling", long: "longNames", few: "tooFew"})) {
            let username = `recap${name}`;
            await dbClient.removeUser(username);
            let res = await dbClient.addUser("bellarmine", username, password, `alex.recap${name}28@bcp.org`, false);
            if (!res.success) throw new Error(res.data?.message ?? res.message);
            await fixtures.save(client.db(beta ? BETA_DATABASE_NAME : STABLE_DATABASE_NAME), username, fixtures[fixture]());
            await dbClient.setColorPalette(username);
            for (let init of ["initWeights", "initAddedWeights", "initAddedAssignments", "initEditedAssignments", "updateClassesForUser", "acceptTerms", "acceptPrivacyPolicy"]) {
                await dbClient[init](username);
            }
        }
        console.log(`Made recapfull, recapsparse, recapfalling, recaplong and recapfew. The password is in recap_seed (server/npm_commands.js)`);
        process.exit();
    },
    email_test: async function () {
        let email = emailJson["email"];
        if (!email || email === "") throw new Error("Configure email.json");
        emailSender.sendPasswordResetToAccountOwner(email, "https://graderoom.me/reset_password?token=TEST", "TESTNAME")
    }
}
