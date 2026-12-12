const socketFunctions = require("./socket");
const {getSyncStatus, getUser} = require("./dbClient");
const {socketUsernameHelper} = require("./socket");
let io;

module.exports = {
    sockets: function (_io) {
        io = _io;

        io.on("connection", async (socket) => {
            let username = socketUsernameHelper(socket);
            let res = await getSyncStatus(username);
            let last = (await getUser(username, {"alerts.lastUpdated": {$slice: -1}})).data.value?.alerts?.lastUpdated?.[0];
            socket.emit("info-initialstatus", {...res.data, lastSynced: last?.timestamp ?? null, buildId: require("./graderoom.js").buildId});
            let roomName = username;
            socket.join(roomName);
            this.logRoom(roomName);
            socket.on("disconnect", () => {
                this.logRoom(roomName);
            });
            socketFunctions.setupSocket(socket);
        });
    }, logRoom: function (roomName) {
        let room = io.sockets.adapter.rooms.get(roomName);
        let size = room ? room.size : 0;
        console.log(size + " socket(s) connected to " + roomName);
        io.to(roomName).emit("info-server-connection", size + " socket(s) connected to " + roomName);
    }
};
