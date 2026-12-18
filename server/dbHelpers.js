const _ = require('lodash');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const md5 = require('md5');
const readline = require('readline');
const https = require('https');
const {Schools, Constants} = require('./enums');

exports.CLASSES_COLLECTION_NAME = 'classes';
exports.CHARTS_COLLECTION_NAME = 'charts';
exports.INTERNAL_API_KEYS_COLLECTION_NAME = 'internal';
exports.WRAPPED_BUILT_COLLECTION_NAME = 'wrapped_built';
exports.ROUNDS_TO_GENERATE_SALT = 10;
exports.USERS_COLLECTION_NAME = 'users';
exports.ARCHIVED_USERS_COLLECTION_NAME = 'archived_users';
exports.CATALOG_COLLECTION_NAME = 'catalog';
exports.BETAKEYS_COLLECTION_NAME = 'betakeys';
exports.ERRORS_COLLECTION_NAME = 'errors';
exports.GENERAL_ERRORS_COLLECTION_NAME = 'general_errors';
exports.STABLE_DATABASE_NAME = 'stable';
exports.BETA_DATABASE_NAME = 'beta';
exports.TEST_DATABASE_NAME = 'test';
exports.COMMON_DATABASE_NAME = 'common';
exports.SCHOOL_USERNAME_LOOKUP_COLLECTION_NAME = 'school_username_lookup';
exports.COSTS_COLLECTION_NAME = 'costs';

// Change this when updateDB changes
exports.dbUserVersion = 47;
exports.dbClassVersion = 4;

exports.sessionIdlePeriod = 8 * 60 * 60 * 1000;
exports.sessionRememberPeriod = 30 * 24 * 60 * 60 * 1000;

exports.minUsersForAverageCalc = 9;

const minPremiumAmount = 5;

const defaultSyncPeriod = 4 * 60 * 60 * 1000; // 4 hours
// The same for every plan: unchanged checks don't upload, so this only spaces out syncs that found changes
// and caps how often auto-sync scrapes PowerSchool
const syncFloor = 15 * 60 * 1000; // 15 minutes

let _changelogArray = [];
let _betaChangelogArray = [];
let _versionNameArray = [];
let _changelogLegend = [];
let _betaChangelogLegend = [];

exports.changelogArray = () => _changelogArray;
exports.betaChangelogArray = () => _betaChangelogArray;
exports.versionNameArray = () => _versionNameArray;

// Update this list with new tutorial keys
exports.tutorialKeys = ['homeSeen', 'navinfoSeen', 'syncChipSeen', 'legendSeen'];

// Only Bellarmine has the sync chip, so other schools start with that step done
exports.tutorialSeenByDefault = (key, school) => key === 'syncChipSeen' && school !== Schools.BELL;

// Update this list with new beta features
exports.betaFeatureKeys = [];
exports.betaFeatureSchoolRestrictions = {};

// Raise a school's number to have every user's next sync rerun the past-years sync (1: NDSJ's past grades page fix)
exports.historyVersions = {[Schools.NDSJ]: 1};
exports.needsHistorySync = (user) => (user.historyVersion ?? 0) < (exports.historyVersions[user.school] ?? 0);

// Moves assignments due after fallEnd from S1 classes into their S2 class, creating one with no grade if missing
exports.splitPastSemester = (s1, s2, fallEnd) => {
    const due = (a) => a.date.replace(/(\d+)\/(\d+)\/(\d+)/, "$3-$1-$2");
    s2 = [...s2];
    let moved = 0;
    s1 = s1.map(cls => {
        let spring = cls.grades.filter(a => a.date && due(a) > fallEnd);
        if (!spring.length) return cls;
        let i = s2.findIndex(c => c.class_name === cls.class_name);
        if (i === -1) {
            s2.push({...cls, overall_percent: false, overall_letter: false, grades: []});
            i = s2.length - 1;
        }
        let have = new Set(s2[i].grades.map(a => a.psaid));
        s2[i] = {...s2[i], grades: [...s2[i].grades, ...spring.filter(a => !have.has(a.psaid))]};
        moved += spring.length;
        return {...cls, grades: cls.grades.filter(a => !spring.includes(a))};
    });
    return {s1, s2, moved};
};

exports.usesExtension = (user) => user.school === Schools.BELL;

exports.skipsServerSync = (user) => user.school === Schools.BELL;

exports.classesCollection = (school) => {
    return school + '_' + this.CLASSES_COLLECTION_NAME;
};

exports.removeId = (value) => {
    if (value.constructor === Object) {
        if ('_id' in value) {
            delete value._id;
        }
    }
    return value;
};

// Looks up a Discord user. Resolves false when Discord says the ID belongs to no one, and null
// on any other failure, which leaves the account page showing the ID it already had. Callers that
// only care whether it worked can keep testing truthiness
exports.fetchDiscordUser = (discordID) => {
    return new Promise((resolve) => {
        if (!process.env.DISCORD_TOKEN || !/^\d+$/.test(discordID)) {
            return resolve(null);
        }
        const options = {
            hostname: "discord.com",
            path: `/api/v10/users/${discordID}`,
            method: "GET",
            timeout: 10000,
            headers: {Authorization: `Bot ${process.env.DISCORD_TOKEN}`}
        };
        const req = https.request(options, (res) => {
            let data = "";
            res.on("data", (chunk) => data += chunk);
            res.on("end", () => {
                if (res.statusCode === 404) {
                    return resolve(false);
                }
                if (res.statusCode !== 200) {
                    return resolve(null);
                }
                try {
                    let user = JSON.parse(data);
                    resolve({name: user.global_name || user.username || null, avatar: user.avatar || null});
                } catch {
                    resolve(null);
                }
            });
        });
        req.on("timeout", () => req.destroy()); // fires the error handler below, so null
        req.on("error", () => resolve(null));
        req.end();
    });
};

// Avatar and name as one inline chip, for the notification messages, which are
// rendered as HTML. The name is whatever the person set on Discord, so escape it
exports.discordChip = (discord) => {
    let display = this.discordDisplay(discord);
    if (!display?.name) {
        return null;
    }
    let img = display.avatar ? `<img class="discord-avatar" src="${_.escape(display.avatar)}" alt=""> ` : '';
    return `${img}<b>${_.escape(display.name)}</b>`;
};

exports.discordDisplay = (discord) => {
    let id = discord?.discordID;
    if (!id) {
        return null;
    }
    // https://discord.com/developers/docs/reference#image-formatting
    let avatar;
    if (discord.avatar) {
        avatar = `https://cdn.discordapp.com/avatars/${id}/${discord.avatar}.${discord.avatar.startsWith('a_') ? 'gif' : 'png'}?size=64`;
    } else if (/^\d+$/.test(id)) {
        avatar = `https://cdn.discordapp.com/embed/avatars/${(BigInt(id) >> 22n) % 6n}.png`;
    } else {
        avatar = null;
    }
    return {id: id, name: discord.discordName ?? null, avatar: avatar};
};

exports.makeKey = (length) => {
    let result = '';
    let characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let charactersLength = characters.length;
    for (let i = 0; i < length; i++) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return result;
};

exports.betaFeatures = (betaFeatures, school) => {
    let obj = {active: true};
    for (let feature of this.betaFeatureKeys) {
        obj[feature] = !!(!Array.isArray(betaFeatures) || betaFeatures.includes(feature)) && (this.betaFeatureSchoolRestrictions[feature] || []).includes(school);
    }
    return obj;
};

exports.validateUsername = (str) => {
    let code, i, len;

    for (i = 0, len = str.length; i < len; i++) {
        code = str.charCodeAt(i);
        if (!(code > 47 && code < 58) && // numeric (0-9)
            !(code > 96 && code < 123)) { // lower alpha (a-z)
            return false;
        }
    }
    return true;
};

exports.validatePassword = (password) => {
    const lowerCaseRegex = new RegExp('^(?=.*[a-z])');
    const upperCaseRegex = new RegExp('^(?=.*[A-Z])');
    const numericRegex = new RegExp('^(?=.*[0-9])');
    let message;
    if (password.length < 6) {
        message = 'Your password must be at least 6 characters long.';
    } else if (password.length > 64) {
        message = 'Your password must be fewer than 64 characters long.';
    } else if (!lowerCaseRegex.test(password)) {
        message = 'Your password must include at least one lowercase character.';
    } else if (!upperCaseRegex.test(password)) {
        message = 'Your password must include at least one uppercase character.';
    } else if (!numericRegex.test(password)) {
        message = 'Your password must include at least one number.';
    }
    return message;
};

exports.validateEmail = (email, school) => {
    let re;
    switch (school) {
        case Schools.BISV:
            re = /^[a-z][a-z][0-9]{5}@basisindependent\.com$/i;
            break;
        case Schools.BELL:
            re = /^[a-z]+(?:-[a-z]+)*\.[a-z]+(?:-[a-z]+)*[0-9]{2}@bcp\.org$/i;
            break;
        case Schools.NDSJ:
            re = /^(?:[a-z]{2,}|[a-z]+(?:-[a-z]+)+)[0-9]{2}@ndsj\.org$/i;
            break;
        default:
            return false;
    }
    return re.test(email);
};

exports.appearanceDefaults = {
    mode: 'system',
    lightTheme: 'light',
    darkTheme: 'dark',
    classColors: [],
    colorPalette: 'clear',
    shuffleColors: false,
    seasonalEffects: true,
    background: 'winter-logo',
    showNonAcademic: false,
    darkModeStart: 946778400000,
    darkModeFinish: 946738800000,
    weightedGPA: true,
    regularizeClassGraphs: true,
    showPlusMinusLines: false,
    reduceMotion: false,
    showMaxGPA: false,
    showFps: false
};

// Anything else under appearance is removed on startup by dbClient.removeUnknownAppearanceKeys
exports.appearanceKeys = [...Object.keys(exports.appearanceDefaults), 'blurEffects'];

exports.makeUser = async (school, username, password, schoolUsername, isAdmin, beta) => {
    return new Promise(resolve => {
        // Do not create user if username is not valid
        if (!this.validateUsername(username)) {
            return resolve({success: false, message: 'Username must contain only lowercase letters and numbers.'});
        }

        // Do not create user if username is longer than 16 characters
        if (username.length > 16) {
            return resolve({success: false, message: 'Username must contain 16 or fewer characters.'});
        }

        // Return descriptive error for password validataion
        let err = this.validatePassword(password);
        if (err) {
            return resolve({success: false, message: err});
        }

        if (!Object.values(Schools).includes(school)) {
            return resolve({success: false, message: 'Please select your school.'});
        }

        // Validate email address
        if (!this.validateEmail(schoolUsername, school)) {
            return resolve({
                success: false,
                message: `This must be your ${school[0].toUpperCase() + school.substring(1)} school email.`
            });
        }

        // Setup personal info with the EXACT same algorithm as the signup page
        let {firstName, lastName, graduationYear} = this.getPersonalInfo(schoolUsername, school);


        // Hash password
        bcrypt.hash(password, this.ROUNDS_TO_GENERATE_SALT, (err, hash) => {
            // Create the user json
            let user = {
                version: this.dbUserVersion,
                school: school,
                username: username,
                password: hash,
                schoolUsername: schoolUsername.toLowerCase(),
                personalInfo: {
                    firstName: firstName, lastName: lastName, graduationYear: graduationYear
                },
                isAdmin: isAdmin,
                betaFeatures: {
                    active: beta
                },
                appearance: structuredClone(this.appearanceDefaults),
                alerts: {
                    lastUpdated: [],
                    latestSeen: _versionNameArray[1] ? beta ? _versionNameArray[1][1] : _versionNameArray.find(v => v[0] !== 'Beta' && v[0] !== 'Known Issues')[1] : '1.0.0',
                    policyLastSeen: 'never',
                    termsLastSeen: 'never',
                    remoteAccess: beta ? 'allowed' : 'denied',
                    tutorialStatus: Object.fromEntries(this.tutorialKeys.map(k => [k, this.tutorialSeenByDefault(k, school)])),
                    notifications: this.buildStarterNotifications(),
                    notificationSettings: {
                        showUpdatePopup: false,
                    },
                },
                weights: {},
                grades: {},
                updatedGradeHistory: [],
                addedAssignments: {},
                editedAssignments: {},
                addedWeights: {},
                sortingData: {
                    dateSort: [], categorySort: []
                },
                loggedIn: [],
                visitDays: [],
                enableLogging: true,
                syncPeriod: defaultSyncPeriod,
                donoData: [],
                discord: {},
                nextAvailableFakePSAID: 1,
            };

            return resolve({success: true, data: {value: user}});
        });
    });
};

exports.isRealTeacher = (teacherName) => typeof teacherName === "string" && teacherName.trim().length > 0;

exports.makeClass = (term, semester, className, teacherName) => {
    return {
        department: null,
        credits: null,
        terms: null,
        uc_csuClassType: null,
        classType: null,
        teachers: this.isRealTeacher(teacherName) ? [this.makeTeacher(teacherName)] : [],
        term: term,
        semester: semester,
        className: className,
        version: this.dbClassVersion
    };
};

exports.makeTeacher = (teacherName) => {
    return {
        weights: {},
        hasWeights: null,
        suggestions: [],
        assignments: {},
        overall_grade: [],
        'teacherName': teacherName
    };
};

exports.lower = (str) => typeof str === "string" ? str.toLowerCase() : undefined;

exports.hash = (username) => {
    let hash = 5381;
    for (let i = 0; i < username.length; i++) {
        hash = ((hash << 5) + hash) + username.charCodeAt(i); /* hash * 33 + c */
    }
    return Math.abs(hash % 10);
};

exports.watchChangelog = () => {
    let md5Previous = null;
    let fsWait = false;
    let filePath = path.resolve('CHANGELOG.md');
    let fileDir = path.dirname(filePath);
    fs.statSync(fileDir);
    fs.watch(fileDir, (event, filename) => {
        if (filename === 'CHANGELOG.md') {
            if (fsWait) {
                return;
            }
            fsWait = setTimeout(() => {
                fsWait = false;
            }, 100);
            fs.access(filename, fs.F_OK, (err) => {
                const _readChangelog = this.readChangelog;
                let waiting;
                let read = function () {
                    if (waiting) {
                        clearTimeout(waiting);
                    }
                    const md5Current = md5(fs.readFileSync(filename));
                    if (md5Current === md5Previous) {
                        return;
                    }
                    md5Previous = md5Current;
                    console.log(`${filename} modified, reading...`);
                    _readChangelog(filename);
                };
                if (err) {
                    if (fs.existsSync(filename)) {
                        read();
                    }
                    console.log(`${filename} not found`);
                    let waitFormula = function (index) {
                        return 500 * Math.ceil(-(40 / (index + 4)) + 10);
                    };
                    let wait = function () {
                        let waitTime = waitFormula(waitIndex) / 1000;
                        waitIndex++;
                        if (!fs.existsSync(filename)) {
                            if (waiting) {
                                clearTimeout(waiting);
                            }
                            console.log(`Try ${waitIndex} | Waiting for ${waitTime} seconds...`);
                            waiting = setTimeout(wait, waitFormula(waitIndex));
                        } else {
                            read();
                        }
                    };
                    let waitIndex = 1;
                    let waitTime = waitFormula(waitIndex) / 1000;
                    if (waiting) {
                        clearTimeout(waiting);
                    }
                    console.log(`Try ${waitIndex} | Waiting for ${waitTime} seconds...`);
                    waiting = setTimeout(wait, waitFormula(waitIndex));
                } else {
                    read();
                }
            });
        }
    });
};

exports.changelog = (beta, versionName) => {
    let idx = _versionNameArray.findIndex(v => v.join(' ').trimEnd() === versionName);
    if (idx === -1) return null;
    if (beta) {
        return _betaChangelogArray[idx];
    } else {
        return _changelogArray[idx];
    }
};

exports.changelogLegend = (beta) => {
    if (beta) {
        return _betaChangelogLegend;
    } else {
        return _changelogLegend;
    }
};

exports.latestVersion = (beta) => {
    let version;
    if (beta) {
        version = _versionNameArray[1].join(' ');
    } else {
        version = _versionNameArray.find(v => v[0] !== 'Beta' && v[0] !== 'Known Issues').join(' ');
    }
    return version;
};

exports.readChangelog = (filename) => {
    async function read() {
        return new Promise(resolve => {
            let resultHTML = '';
            let betaResultHTML = '';
            let legendHTML = '';
            let betaLegendHTML = '';
            let items = [];
            let bodyCount = -1;
            let item = {title: '', date: '', content: {}};
            let versionNames = [];
            const line_counter = ((i = 0) => () => ++i)();
            let lineReader = readline.createInterface({
                input: fs.createReadStream(filename)
            });
            lineReader.on('line', (line, lineno = line_counter()) => {
                if (line.substring(0, 3) === '###') {
                    item.content[line.substring(4)] = [];
                    bodyCount++;
                } else if (line.substring(0, 2) === '##') {
                    if (item.title !== '') {
                        if (item.title !== 'Known Issues') {
                            versionNames.push(item.title.split(' '));
                        } else {
                            versionNames.push(['Known Issues', '']);
                        }
                        items.push(item);
                        item = {title: '', date: '', content: {}};
                        bodyCount = -1;
                    }
                    item.title = line.substring(4, line.indexOf(']'));
                    item.date = line.substring(line.indexOf('-') + 2);
                } else if (line[0] === '-') {
                    let _line = line.substring(2);
                    let open = true;
                    for (let i = 0; i < _line.length; i++) {
                        if (_line[i] === '`') {
                            _line = _line.slice(0, i) + `${open ? '<span class=\'mono\'>' : '</span>'}` + _line.slice(i + 1);
                            open = !open;
                        }
                    }
                    _line = _line.replaceAll(/<github\s*issue\s*=\s*"\d*"\s*>(?:|(?:.(?!<\/github>))*.)<\/github>/g, (str) => {
                        let num = str.substring(str.indexOf('"') + 1, str.indexOf('"', str.indexOf('"') + 1));
                        let val = str.substring(str.indexOf('>') + 1, str.indexOf('<', str.indexOf('>') + 1));
                        return `${val} <span class="changelog-fixes"><i class="fa fa-github"></i> <a href="https://github.com/graderoom/graderoom-website/issues/${num}/" target="_blank">#${num}</a></span>`;
                    });
                    if (item.title === 'Known Issues' || item.title.substring(0, 12) === 'Announcement') {
                        if (!item.content['Default']) {
                            item.content['Default'] = [];
                        }
                        item.content['Default'].push(_line);
                    } else if (item.content[Object.keys(item.content)[bodyCount]]) {
                        item.content[Object.keys(item.content)[bodyCount]].push(_line);
                    } else {
                        // Prevents changelog file errors from crashing server
                        if (!item.content['Unfiled']) {
                            item.title = 'This shouldn\'t have happened. Send a bug report in More > Send Feedback. ERR #' + lineno;
                            item.content['Unfiled'] = [];
                        }
                        item.content['Unfiled'].push(_line);
                    }
                }
            }).on('close', () => {
                if (!items.length) return resolve();
                items.push(item);
                versionNames.push(item.title.split(' '));
                _versionNameArray = versionNames;
                let currentVersionFound = false;
                let betaCurrentVersionFound = false;
                for (let i = 0; i < items.length; i++) {
                    resultHTML += '<div class="changelog-item';
                    betaResultHTML += '<div class="changelog-item';
                    legendHTML += '<div class="';
                    betaLegendHTML += '<div class="';
                    if (items[i].title.substring(0, 4) === 'Beta') {
                        if (!betaCurrentVersionFound) {
                            betaResultHTML += ' current';
                            betaLegendHTML += ' current';
                            betaCurrentVersionFound = true;
                        }
                        resultHTML += '">';
                        betaResultHTML += '">';
                        legendHTML += '">';
                        betaLegendHTML += '">';
                    } else if (items[i].title.substring(0, 6) === 'Stable') {
                        if (!currentVersionFound) {
                            resultHTML += ' current">';
                            legendHTML += ' current">';
                            currentVersionFound = true;
                        } else {
                            resultHTML += ' stable">';
                            legendHTML += ' stable">';
                        }
                        if (!betaCurrentVersionFound) {
                            betaResultHTML += ' current">';
                            betaLegendHTML += ' current">';
                            betaCurrentVersionFound = true;
                        } else {
                            betaResultHTML += ' stable">';
                            betaLegendHTML += ' stable">';
                        }
                    } else if (items[i].title.substring(0, 12) === 'Announcement') {
                        betaResultHTML += ' announcement">';
                        resultHTML += ' announcement">';
                        betaLegendHTML += ' announcement">';
                        legendHTML += ' announcement">';
                    } else if (items[i].title.substring(0, 12) === 'Known Issues') {
                        betaResultHTML += ' known-issues">';
                        resultHTML += ' known-issues">';
                        betaLegendHTML += ' known-issues">';
                        legendHTML += ' known-issues">';
                    } else {
                        betaResultHTML += '">';
                        resultHTML += '">';
                        betaLegendHTML += '">';
                        legendHTML += '">';
                    }
                    resultHTML += '<div class="header">';
                    resultHTML += '<div class="title">' + items[i].title + '</div>';
                    resultHTML += '<div class="date">' + items[i].date + '</div>';
                    resultHTML += '</div>';
                    resultHTML += '<div class="content">';
                    betaResultHTML += '<div class="header">';
                    betaResultHTML += '<div class="title">' + items[i].title + '</div>';
                    betaResultHTML += '<div class="date">' + items[i].date + '</div>';
                    betaResultHTML += '</div>';
                    betaResultHTML += '<div class="content">';
                    legendHTML += items[i].title;
                    legendHTML += '<p class="date">' + items[i].date + '</p>';
                    betaLegendHTML += items[i].title;
                    betaLegendHTML += '<p class="date">' + items[i].date + '</p>';
                    if (items[i].title !== 'Known Issues' && items[i].title.substring(0, 12) !== 'Announcement') {
                        for (let j = 0; j < Object.keys(items[i].content).length; j++) {
                            resultHTML += '<div class="type ' + Object.keys(items[i].content)[j].toLowerCase() + '">' + Object.keys(items[i].content)[j];
                            betaResultHTML += '<div class="type ' + Object.keys(items[i].content)[j].toLowerCase() + '">' + Object.keys(items[i].content)[j];
                            for (let k = 0; k < items[i].content[Object.keys(items[i].content)[j]].length; k++) {
                                resultHTML += '<span class="body">' + items[i].content[Object.keys(items[i].content)[j]][k] + '</span>';
                                betaResultHTML += '<span class="body">' + items[i].content[Object.keys(items[i].content)[j]][k] + '</span>';
                            }
                            resultHTML += '</div>';
                            betaResultHTML += '</div>';
                        }
                    } else {
                        if (!items[i].content['Default']) {
                            items[i].content['Default'] = [];
                        }
                        for (let j = 0; j < items[i].content["Default"].length; j++) {
                            resultHTML += '<span class="body">' + items[i].content['Default'][j] + '</span>';
                            betaResultHTML += '<span class="body">' + items[i].content['Default'][j] + '</span>';
                        }
                    }
                    resultHTML += '</div>';
                    resultHTML += '</div>|';
                    betaResultHTML += '</div>';
                    betaResultHTML += '</div>|';
                    legendHTML += '</div>|';
                    betaLegendHTML += '</div>|';
                }
                _changelogArray = resultHTML.split('|');
                _betaChangelogArray = betaResultHTML.split('|');
                _changelogLegend = legendHTML.split('|');
                _betaChangelogLegend = betaLegendHTML.split('|');
                return resolve();
            });
        });
    }

    read().then(() => {
        console.log(`${filename} parsed`);
    });
};

exports.getPersonalInfo = (email, school) => {
    let firstName, lastName, graduationYear;
    switch (school) {
        case Schools.BISV:
            firstName = email.indexOf('_') === -1 ? email : email.substring(0, email.indexOf('_'));
            firstName = firstName[0].toUpperCase() + firstName.substring(1).toLowerCase();
            break;
        case Schools.BELL:
            // First Name
            firstName = email.indexOf('.') === -1 ? email : email.substring(0, email.indexOf('.'));
            firstName = firstName[0].toUpperCase() + firstName.substring(1).toLowerCase();

            // Last Name
            lastName = email.indexOf('.') === -1 ? '' : email.indexOf(email.match(/\d/)) === -1 ? email.substring(email.indexOf('.') + 1) : email.substring(email.indexOf('.') + 1, email.indexOf(email.match(/\d/)));
            lastName = lastName[0].toUpperCase() + lastName.substring(1).toLowerCase();

            // Graduation Year
            graduationYear = email.indexOf(email.match(/\d/)) === -1 ? '' : email.indexOf('@') === -1 ? email.substring(email.indexOf(email.match(/\d/))) : email.substring(email.indexOf(email.match(/\d/)), email.indexOf('@'));
            if (graduationYear) {
                graduationYear = parseInt(graduationYear);
                graduationYear += 2000;
            }
            break;
        case Schools.NDSJ:
            // First Name
            firstName = email.substring(0, 1).toUpperCase();

            // Last Name
            lastName = email.indexOf(email.match(/\d/)) === -1 ? email.substring(1) : email.substring(1, email.indexOf(email.match(/\d/)));
            lastName = lastName.length <= 1 ? lastName.toUpperCase() : lastName[0].toUpperCase() + lastName.substring(1).toLowerCase();

            // Graduation Year
            graduationYear = email.indexOf(email.match(/\d/)) === -1 ? '' :
                email.indexOf('@') === -1 ? email.substring(email.indexOf(email.match(/\d/))) : email.substring(email.indexOf(email.match(/\d/)), email.indexOf('@'));
            if (graduationYear) {
                graduationYear = parseInt(graduationYear);
                graduationYear += 2000;
            }
            break;
        default:
            break;
    }
    return {firstName, lastName, graduationYear};
};

exports.shuffleArray = (array) => {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
};

/**
 * Determines if two weights are identical
 * (Both are point-based or have same weight names & values_
 * @returns {boolean} true if both weights are identical
 */
exports.compareWeights = (weight1, weight2) => {
    if (weight1.hasWeights !== weight2.hasWeights) {
        return false;
    }
    return _.isEqual(weight1.weights, weight2.weights);
};

/**
 * Determines if given weight is custom in comparison to verifiedWeight.
 * (Allows verified weight to have additional weights)
 * @returns {boolean} true if given weight is custom
 */
exports.isCustom = (weight, verifiedWeight) => {
    if (weight.hasWeights !== verifiedWeight.hasWeights) {
        return true;
    } else if (weight.hasWeights === false) {
        return false;
    }
    for (let key in weight.weights) {
        if (!(key in verifiedWeight.weights)) continue;
        if (weight.weights[key] !== verifiedWeight.weights[key]) {
            return true;
        }
    }
    return false;
};

exports.fixWeights = (hasWeights, weights) => {
    if (typeof hasWeights !== 'boolean') {
        throw `ERROR: invalid hasWeights type: ${typeof hasWeights}`;
    }
    let modWeights = {};
    for (let key in weights) {
        if (hasWeights === false || weights[key] === null || modWeights[key] === '') {
            modWeights[key] = null;
        } else {
            modWeights[key] = parseFloat(weights[key]);
            if (isNaN(modWeights[key])) {
                throw `ERROR: invalid weights values (isNaN): ${weights[key]}`;
            }
        }
    }
    return [hasWeights, modWeights];
};

exports.isNotToday = (date) => {
    return date.getTime() < (Date.parse(new Date().toDateString()));
};

exports.buildStarterNotifications = () => {
    return [{
        id: 'starter0',
        type: 'announcement',
        title: 'Notification!',
        message: 'This is a pinned notification. Click on it to open the notification panel.',
        dismissible: true,
        dismissed: false,
        important: true,
        pinnable: false,
        pinned: true,
        createdDate: -1,
    }, {
        id: 'starter1',
        type: 'announcement',
        title: 'Hover Me!',
        message: 'Important notifications will glow. Most notifications will have actions on the right. Hover them to see what they do.',
        dismissible: true,
        dismissed: false,
        important: true,
        pinnable: true,
        pinned: false,
        createdDate: -2,
    }, {
        id: 'starter2',
        type: 'announcement',
        title: 'Hover Me Next!',
        message: 'Some notifications require you to take some kind of action.' +
            this.notificationButton(`dismissById('starter2')`, `Click Me to Dismiss!`),
        dismissible: false,
        dismissed: false,
        important: false,
        pinnable: false,
        pinned: false,
        createdDate: -3,
    }, {
        id: 'starter3',
        type: 'announcement',
        title: 'Hover Me Last!',
        message: 'This is what most of your notifications will look like. The color on the top left signifies the notification type. Hover each to see what they mean.',
        dismissible: true,
        dismissed: false,
        important: false,
        pinnable: true,
        pinned: false,
        createdDate: -4,
    }];
};

exports.notificationButton = function (onclickString, innerText) {
    return `<br><span class="notification-button" onclick="${onclickString}"><b><i class=\"fa fa-external-link-square\"></i> ${innerText}</b></span>`;
};

exports.notificationTextField = function (id, onsubmitString, inputType, placeholderText, min = '', max = '', step = '') {
    return `<br>
            <div class="form-group notification-text-field">
            <input id='${id}' type='${inputType}' placeholder='${placeholderText}' min='${min}' max='${max}' step='${step}' class="form-control">
            <btn onclick='${onsubmitString}' class="btn btn-sm">Submit</btn>
            </div>`;
};

exports.donoHelper = function (totalDonos) {
    return {premium: totalDonos >= minPremiumAmount};
};

exports.donoAttributes = function (donos) {
    let totalDonos = donos.map(d => d.receivedValue).reduce((a, b) => a + b, 0);
    return exports.donoHelper(totalDonos);
};

exports.minSyncPeriod = function () {
    return syncFloor;
};

exports.effectiveSyncPeriod = function (donoData, syncPeriod) {
    return Math.max(exports.minSyncPeriod(donoData), syncPeriod || 0);
};

exports.syncPeriodOptions = [15, 30, 60, 120, 240, 480, 720, 1440].map(m => m * 60 * 1000);

exports.defaultSyncPeriod = defaultSyncPeriod;

// v8.3.2 started recording visitDays partway through this day, on stable and beta alike. Activity before the
// next day is only a lower bound, inferred from logins and syncs
exports.visitsTrackedFrom = new Date(2026, 9, 21).getTime();

exports.wrappedSemesters = {
    "19-20": {S2: {start: new Date(2020, 0, 8).getTime(), drop: new Date(2020, 4, 30).getTime()}},
    "20-21": {
        S1: {start: new Date(2020, 7, 16).getTime(), drop: new Date(2020, 11, 27).getTime()},
        S2: {start: new Date(2021, 0, 7).getTime(), drop: new Date(2021, 5, 2).getTime()}
    },
    "21-22": {
        S1: {start: new Date(2021, 7, 16).getTime(), drop: new Date(2021, 11, 26).getTime()},
        S2: {start: new Date(2022, 0, 7).getTime(), drop: new Date(2022, 5, 1).getTime()}
    },
    "22-23": {
        S1: {start: new Date(2022, 7, 15).getTime(), drop: new Date(2022, 11, 30).getTime()},
        S2: {start: new Date(2023, 0, 9).getTime(), drop: new Date(2023, 5, 2).getTime()}
    },
    "23-24": {
        S1: {start: new Date(2023, 7, 14).getTime(), drop: new Date(2023, 11, 29).getTime()},
        S2: {start: new Date(2024, 0, 8).getTime(), drop: new Date(2024, 4, 31).getTime()}
    },
    "24-25": {
        S1: {start: new Date(2024, 7, 15).getTime(), drop: new Date(2024, 11, 29).getTime()},
        S2: {start: new Date(2025, 0, 6).getTime(), drop: new Date(2025, 4, 30).getTime()}
    },
    "25-26": {
        S1: {start: new Date(2025, 7, 14).getTime(), drop: new Date(2025, 11, 29).getTime()},
        S2: {start: new Date(2026, 0, 6).getTime(), drop: new Date(2026, 5, 1).getTime()}
    },
    "26-27": {S1: {start: new Date(2026, 7, 13).getTime(), drop: new Date(2026, 11, 28).getTime()}}
};

exports.wrappedActiveDays = function (user, start, end) {
    let toDay = (t) => Date.parse(new Date(t).toDateString());
    let syncs = (user.alerts?.lastUpdated ?? []).map(u => u.timestamp);
    return [...new Set([...user.visitDays ?? [], ...syncs, ...user.loggedIn ?? []].map(toDay))]
        .filter(d => d >= start && d < end).sort((a, b) => a - b);
};

exports.wrappedLongestStreak = function (days) {
    let longest = days.length ? 1 : 0;
    for (let i = 1, run = 1; i < days.length; i++) {
        run = Math.round((days[i] - days[i - 1]) / (24 * 60 * 60 * 1000)) === 1 ? run + 1 : 1;
        longest = Math.max(longest, run);
    }
    return longest;
};

exports.wrappedMinDays = 3;

// Shown on Settings and the Appearance tab until the user opens Appearance once (seenBadges on their doc), while the
// themes it points to are on promo
exports.newBadge = "holiday-themes-2026";

// Before 91e4b8b, loggedIn held only the last login or sync
exports.loginsTrackedFrom = Date.UTC(2020, 3, 2, 19, 10);

exports.computeWrapped = function (user, term, semester, now = Date.now()) {
    let range = exports.wrappedSemesters[term]?.[semester];
    if (!range) return null;
    let frozen = user.wrapped?.[term + semester];
    let days = frozen ? null : exports.wrappedActiveDays(user, range.start, Math.min(now, range.drop));
    let first = user.loggedIn?.[0] ?? null;
    let accountCreatedBefore = first !== null && first < exports.loginsTrackedFrom;
    let usage = frozen ?? {accountCreated: accountCreatedBefore ? exports.loginsTrackedFrom : first, accountCreatedBefore,
        daysActive: days.length, longestStreak: exports.wrappedLongestStreak(days)};

    let classes = user.grades?.[term]?.[semester] ?? [];
    let isGraded = (g) => g.exclude !== true && g.points_gotten !== false && g.points_possible > 0;
    let pickable = classes.map(c => !c.nonAcademic && (c.grades ?? []).some(isGraded));
    let gradedWork = classes.map(c => (c.grades ?? []).filter(isGraded));
    let all = gradedWork.flat();
    let perfect = all.filter(g => g.points_gotten >= g.points_possible).length;
    let best = classes.map((c, index) => ({c, index})).filter(({c, index}) => pickable[index] && typeof c.overall_percent === "number")
        .sort((a, b) => b.c.overall_percent - a.c.overall_percent || gradedWork[b.index].length - gradedWork[a.index].length)[0];

    return {
        ...usage,
        perfectScores: perfect,
        gradedAssignments: all.length,
        bestClass: best ? {className: best.c.class_name, index: best.index} : null,
        classes: classes.map((c, index) => ({className: c.class_name, index})).filter(c => pickable[c.index]),
    };
};

exports.nextSyncAllowed = function (lastSyncTimestamp, donoData) {
    return Date.now() >= exports.nextSyncWhen(lastSyncTimestamp, donoData);
};

exports.nextSyncWhen = function (lastSyncTimestamp, donoData) {
    return lastSyncTimestamp + exports.minSyncPeriod(donoData);
}

// The Host header is chosen by the client, so a reset link built from it can point anywhere
exports.resetLink = function (token, beta) {
    return (beta ? "https://beta.graderoom.me" : "https://graderoom.me") + "/reset_password?token=" + token;
};

exports.processClasses = function (classes, forHistory=false) {
    if (!Array.isArray(classes)) {
        return {success: false, data: {message: 'Invalid data', log: 'Invalid classes'}};
    }

    if (classes.length > 20) {
        return {success: false, data: {message: 'Too many classes', log: 'Too many classes'}};
    }

    let newGrades = [];
    for (let class_ of classes) {
        if (typeof class_ !== 'object') {
            return {success: false, data: {message: 'Invalid classes', log: JSON.stringify(class_)}};
        }

        let {extension_version, class_name, teacher_name, overall_percent, overall_letter, student_id, section_id, ps_locked, grades} = class_;
        if (extension_version === undefined) {
            extension_version = "1.6.0";
        }
        if (!exports.checkVersion(extension_version, [1, 6, 0])) {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid extension version'}};
        }
        if (typeof class_name !== 'string') {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid class name'}};
        }
        if (typeof teacher_name !== 'string' && !(forHistory && teacher_name === false)) {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid teacher name'}};
        }
        if (typeof overall_percent !== 'number' && overall_percent !== false) {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid overall_percent'}};
        }
        // A letter we don't know (another school's scale) counts as no letter rather than failing the sync
        if (typeof overall_letter !== 'string' || !Constants.validLetterGradeRegex.test(overall_letter)) {
            // Anonymous: only the letter, so new letters can be added to validLetterGradeRegex
            if (overall_letter !== false) console.log("[scrape-debug]", JSON.stringify({kind: "letter", data: overall_letter}));
            overall_letter = false;
        }
        if (typeof student_id !== 'string' && !(forHistory && student_id === false)) {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid student id'}};
        }
        if (typeof section_id !== 'string' && !(forHistory && section_id === false)) {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid section id'}};
        }
        if (typeof ps_locked !== 'boolean') {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid ps_locked'}};
        }
        if (!Array.isArray(grades)) {
            return {success: false, data: {message: 'Invalid classes', log: 'Invalid grades'}};
        }

        if (grades.length > 200) {
            return {success: false, data: {message: 'Too many grades', log: 'Too many grades'}};
        }

        let cleanGrades = [];
        let expectLateAndMissing = exports.checkVersion(extension_version, [1, 6, 1]);

        for (let grade of grades) {
            let {date, category, assignment_name, exclude, points_possible, points_gotten, grade_percent, psaid, late, missing, description, comment} = grade;

            // Make sure date is MM/DD/YYYY
            if (typeof date !== 'string') {
                return {success: false, data: {message: 'Invalid grades', log: 'Invalid date'}};
            }
            if (!exports.checkValidMMDDYYYY(date)) {
                return {success: false, data: {message: 'Invalid grades', log: `Invalid date ${date}`}};
            }

            if (typeof category !== 'string' || typeof assignment_name !== 'string' || typeof exclude !== 'boolean') {
                return {success: false, data: {message: 'Invalid grades', log: 'Invalid category/assignment name/exclude'}};
            }

            if (points_possible !== false && typeof points_possible !== 'number') {
                return {success: false, data: {message: 'Invalid grades', log: 'Invalid points_possible'}};
            }
            if (!Number.isFinite(points_gotten)) {
                points_gotten = false;
            }
            if (points_gotten !== false && points_possible === false) {
                return {success: false, data: {message: 'Invalid grades', log: 'Points possible cannot be empty if points gotten is not empty'}}
            }

            if (grade_percent !== false && typeof grade_percent !== 'number') {
                return {success: false, data: {message: 'Invalid grades', log: 'Invalid grade_percent'}};
            }
            if (typeof psaid !== 'number') {
                return {success: false, data: {message: 'Invalid grades', log: 'Invalid psaid'}};
            }
            if (expectLateAndMissing) {
                if (typeof late !== 'boolean') {
                    return {success: false, data: {message: 'Invalid grades', log: 'Invalid late'}};
                }
                if (typeof missing !== 'boolean') {
                    return {success: false, data: {message: 'Invalid grades', log: 'Invalid missing'}};
                }
            } else if (late !== undefined || missing !== undefined) {
                return {success: false, data: {message: 'Invalid late', log: 'Unexpected late/missing'}};
            }

            cleanGrades.push({
                assignment_name: assignment_name,
                date: date,
                category: category,
                grade_percent: grade_percent,
                points_gotten: points_gotten,
                points_possible: points_possible,
                exclude: exclude,
                missing: missing,
                late: late,
                psaid: psaid,
                description: typeof description === 'string' && description ? description : false,
                comment: typeof comment === 'string' && comment ? comment : false,
            });
        }

        newGrades.push({
            class_name: class_name,
            teacher_name: teacher_name,
            overall_percent: overall_percent,
            overall_letter: overall_letter,
            student_id: student_id,
            section_id: section_id,
            ps_locked: ps_locked,
            local_scrape: true,
            grades: cleanGrades,
        });
    }

    return {success: true, data: {value: newGrades}};
}

exports.checkValidTerm = function (term) {
    if (typeof term !== 'string') return false;
    if (!/^\d{2}-\d{2}$/.test(term)) return false;
    let [startYear, endYear] = term.split('-').map(x => parseInt(x, 10));
    return (endYear === 0 ? 100 : endYear) - startYear === 1;
}

exports.checkValidSemester = function (semester) {
    if (typeof semester !== 'string') return false;
    return (['S1', 'S2', 'S3']).includes(semester);
}

exports.checkValidMMDDYYYY = function (dateString) {
    if (dateString.length !== 10 || dateString[2] !== '/' || dateString[5] !== '/') {
        return false;
    }
    let dateObj = new Date(dateString);
    if (dateObj.toString() === 'Invalid Date') {
        return false;
    }
    const month = dateObj.getMonth() + 1; // getMonth() is 0-indexed
    const day = dateObj.getDate();
    const year = dateObj.getFullYear();

    // Extract components from the input string
    const parts = dateString.split('/');
    if (parts.length !== 3) {
        return false;
    }
    const inputMonth = parseInt(parts[0], 10);
    const inputDay = parseInt(parts[1], 10);
    const inputYear = parseInt(parts[2], 10);

    // Compare parsed components with input components to ensure no date rollover
    return month === inputMonth && day === inputDay && year === inputYear;
};

exports.checkVersion = function (version, requiredVersion) {
    if (typeof version !== 'string') return false;

    let installedVersion = version.split('.').map(x => parseInt(x));
    if (installedVersion.length === 0 || installedVersion.some(isNaN)) return false;

    for (let i = 1; i < Math.max(requiredVersion.length, installedVersion.length); i++) {
        let curr = requiredVersion[i] || 0;
        let inst = installedVersion[i] || 0;
        if (inst > curr) {
            return true; // Installed version is newer
        } else if (inst < curr) {
            return false; // Installed version is older
        }
    }
    return true; // Versions are the same
}
