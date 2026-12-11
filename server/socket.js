const dbClient = require('./dbClient');
const socketManager = require('./socketManager');
const {effectiveSyncPeriod} = require('./dbHelpers');

// In-memory, so it only holds within one server process; move to Redis if the server is ever clustered
const runningUploads = new Set();

module.exports = {
    socketUsernameHelper: _socketUsernameHelper,
    setupSocket: function (socket) {
        if (process.env.NODE_ENV !== 'production') {
            logSocket(socket);
        }
        // A malformed payload makes a handler throw, and an uncaught rejection kills the process
        const on = (event, handler) => socket.on(event, (...args) => handler(...args).catch(e => console.error(`Error handling ${event}:`, e)));
        // One upload of this kind per user at a time, across all their tabs. A tab turned away gets the
        // running upload's result, which goes to the whole room
        const oneAtATime = (event, handler) => on(event, async (...args) => {
            let key = `${event}:${_socketUsernameHelper(socket)}`;
            if (runningUploads.has(key)) return;
            runningUploads.add(key);
            try {
                await handler(...args);
            } finally {
                runningUploads.delete(key);
            }
        });
        on('settings-change', async (data) => {
            let keys = Object.keys(data);
            for (let key of keys) {
                let value = data[key];
                let resp;
                switch (key) {
                    case 'enableLogging':
                        resp = await dbClient.setEnableLogging(_socketUsernameHelper(socket), value);
                        break;
                    case 'showFps':
                        resp = await dbClient.setShowFps(_socketUsernameHelper(socket), value);
                        break;
                    case 'theme':
                        let {
                            mode,
                            darkModeStart,
                            darkModeFinish,
                            seasonalEffects,
                            blurEffects,
                            background,
                            lightTheme,
                            darkTheme,
                        } = value;
                        resp = await dbClient.setTheme(_socketUsernameHelper(socket), mode, darkModeStart, darkModeFinish, seasonalEffects, blurEffects, background, lightTheme, darkTheme);
                        break;
                    case 'regularizeClassGraphs':
                        resp = await dbClient.setRegularizeClassGraphs(_socketUsernameHelper(socket), value);
                        break;
                    case 'showPlusMinusLines':
                        resp = await dbClient.setShowPlusMinusLines(_socketUsernameHelper(socket), value);
                        break;
                    case 'reduceMotion':
                        resp = await dbClient.setReduceMotion(_socketUsernameHelper(socket), value);
                        break;
                    case 'syncPeriod':
                        resp = await dbClient.setSyncPeriod(_socketUsernameHelper(socket), value);
                        break;
                }
                if (resp?.success) {
                    socketManager.emitToRoom(_socketUsernameHelper(socket), 'success-settings-change', resp.data);
                } else {
                    // The page already shows the change, so send what's stored to put it back
                    let user = (await dbClient.getUser(_socketUsernameHelper(socket), {appearance: 1, syncPeriod: 1, enableLogging: 1, donoData: 1})).data.value;
                    let stored = {
                        ...user?.appearance,
                        enableLogging: user?.enableLogging,
                        syncPeriod: user && effectiveSyncPeriod(user.donoData, user.syncPeriod)
                    };
                    let names = key === 'theme' ? ['mode', 'darkModeStart', 'darkModeFinish', 'seasonalEffects', 'blurEffects', 'background', 'lightTheme', 'darkTheme'] : [key];
                    let settings = Object.fromEntries(names.filter(n => stored[n] !== undefined).map(n => [n, stored[n]]));
                    socketManager.emitToRoom(_socketUsernameHelper(socket), 'fail-settings-change', {...resp?.data, settings});
                }
            }
        });
        on('start-update', async (data) => {
            let username = _socketUsernameHelper(socket);
            let gradeSync = data.gradeSync;
            let schoolPass = data.schoolPassword;
            let userPass = data.userPassword;

            if (userPass) {
                if (gradeSync) {
                    let resp = await dbClient.login(username, userPass);
                    if (!resp?.success) {
                        socketManager.emitToRoom(username, 'sync-fail-general', {message: resp.data.message});
                        return;
                    }
                } else {
                    let resp = await dbClient.decryptAndGetSchoolPassword(username, userPass);
                    if (resp?.success) {
                        schoolPass = resp.data.value;
                    } else {
                        socketManager.emitToRoom(username, 'sync-fail-general', {message: resp.data.message});
                        return;
                    }
                }
            }

            await dbClient.updateGrades(username, schoolPass, userPass, gradeSync);
        });
        on('can-i-update', async (data) => {
            let username = _socketUsernameHelper(socket);
            let resp = await dbClient.canIUpdate(username);
            if (resp.success) {
                socketManager.emitToRoom(username, 'you-can-update', {token: data.token});
            } else {
                socketManager.emitToRoom(username, 'sync-limit', resp.data);
            }
        });
        oneAtATime('start-update-from-user', async (data) => {
            let username = _socketUsernameHelper(socket);
            let resp = await dbClient.updateGradesFromUser(username, data);
            if (!resp.success) {
                if (resp.data.message !== 'You need to wait before syncing again.') {
                    socketManager.emitToRoom(username, 'sync-fail-general', {message: resp.data.message});
                }
            }
        });
        oneAtATime('start-update-history-from-user', async (data) => {
            let username = _socketUsernameHelper(socket);
            let resp = await dbClient.updateGradeHistoryFromUser(username, data);
            if (!resp.success) {
                socketManager.emitToRoom(username, 'sync-fail-general', {message: resp.data.message});
            }
        })
        on('notification-settings-change', async (data) => {
            let keys = Object.keys(data);
            for (let key of keys) {
                let value = data[key];
                let resp;
                switch (key) {
                    case 'showUpdatePopup':
                        resp = await dbClient.setShowUpdatePopup(_socketUsernameHelper(socket), value);
                        break;
                }
                if (resp?.success) {
                    socketManager.emitToRoom(_socketUsernameHelper(socket), 'success-notification-settings-change', resp.data);
                } else {
                    socketManager.emitToRoom(_socketUsernameHelper(socket), 'fail-notification-settings-change', resp?.data);
                }
            }
        });
        on('notification-update', async (data) => {
            let id = data.id;
            let update = data.data;
            let resp = await dbClient.updateNotification(_socketUsernameHelper(socket), id, update);
            if (resp?.success) {
                socketManager.emitToRoom(_socketUsernameHelper(socket), 'success-notification-update', resp.data);
            } else {
                socketManager.emitToRoom(_socketUsernameHelper(socket), 'fail-notification-update', resp.data);
            }
        });
        on('discord-verify', async (data) => {
            let username = _socketUsernameHelper(socket);
            let resp = await dbClient.discordVerify(username, data.verificationCode);
            await dbClient.deleteNotification(username, 'discord-verify');

            // createNotification stores as well as emits, so this survives the
            // reload the client does to redraw Settings. It also refuses an id
            // that is already there, hence the delete on a second attempt
            let id = resp.success ? 'discord-verified' : 'discord-fail';
            await dbClient.deleteNotification(username, id);
            await dbClient.createNotification(
                username,
                id,
                resp.success ? 'discord' : 'error',
                resp.success ? 'Discord Verified!' : 'Verification Failed',
                resp.success ? `${resp.data.chip ?? "Your Discord account"} is now connected to your Graderoom account. Run <span class="mono">/roles</span> in Discord to get your roles!` : resp.data.message,
                true, false, false, true, true, Date.now()
            );

            if (resp.success) {
                // Lets Settings repaint the linked account without a reload
                socketManager.emitToRoom(username, 'discord-linked', resp.data.display);
            }
        });
    },
};

function logSocket(socket) {

    function displayNicely(...args) {
        return args.map(arg => {
            return JSON.stringify(arg);
        });
    }

    socket.onAny((event, ...args) => {
        if (event.startsWith('info')) {
            console.info(event + ' | ' + displayNicely(...args).join(' | '));
        } else if (event.startsWith('error')) {
            console.error(event + ' | ' + displayNicely(...args).join(' | '));
        } else if (event.startsWith('fail')) {
            console.warn(event + ' | ' + displayNicely(...args).join(' | '));
        } else {
            console.log(event + ' | ' + displayNicely(...args).join(' | '));
        }
    });
}

function _socketUsernameHelper(socket) {
    return (socket.request.user.isAdmin ? socket.request.headers.referer.split('usernameToRender=')[1]?.split('&')[0] : undefined) ?? socket.request.user.username;
}
