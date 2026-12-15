const express = require("express");
const app = express();
app.set("trust proxy", 1); // nginx
const http = require("http");
const productionEnv = process.env.NODE_ENV === "production";
if (!productionEnv) {
    require("dotenv").config();
}
// Express 4 doesn't catch a rejected async handler, and one stray rejection shouldn't take every user offline.
// The request that caused it gets no response, so fix the handler too; this only keeps the process up
process.on("unhandledRejection", (reason) => console.error("Unhandled rejection:", reason));
const httpPort = parseInt(process.env.port);
const isBetaServer = httpPort !== 5996;
const flash = require("connect-flash");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
const bodyParser = require("body-parser");
const redis = require("redis");
const session = require("express-session");
const passport = require("passport");
const {watchChangelog, readChangelog, donoAttributes, sessionIdlePeriod} = require("./dbHelpers");
const {Constants} = require("./enums");

module.exports.beta = isBetaServer;
module.exports.buildId = (() => {
    try {
        return require("child_process").execSync("git rev-parse --short HEAD").toString().trim();
    } catch {
        return "";
    }
})();

readChangelog("CHANGELOG.md");
watchChangelog();

// MONGO TIME
const mongo = require("./dbClient");
const {rateLimit} = require("./middleware");
let mongoUrl;
if (productionEnv) {
    mongoUrl = process.env.DB_URL;
} else {
    mongoUrl = "mongodb://127.0.0.1:27017";
}
mongo.config(mongoUrl, productionEnv, isBetaServer).then(() => {
    mongo.init().then(async () => {
        if (!productionEnv) {
            let pass = await require("./dbTests").runAll();
            if (!pass) {
                console.log("Some tests failed. Server will not start. Exiting...");
                process.exit();
            }
        }

        await mongo.updateAllClasses();
        await mongo.updateAllUsers();
        mongo.startWrappedBuild();
        setInterval(() => mongo.startWrappedBuild(), 60 * 60 * 1000);
        console.log('Starting node.js server...');

        require("./passport")(passport); // pass passport for configuration

        // set up our express application
        app.use(morgan("dev")); // log every request to the console
        app.use(cookieParser()); // read cookies (needed for auth)
        app.use(bodyParser.json({limit: '1mb'})); // get information from html forms
        app.use(bodyParser.urlencoded({limit: '1mb', extended: true}));

        app.set("view engine", "ejs"); // set up ejs for templating #todo do we want this
        // For JSON inside <script>: a "</script>" or line separator in a string would end or break the script
        app.locals.json = value => JSON.stringify(value)?.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

        // required for passport
        let {RedisStore} = require("connect-redis");
        let redisPort = httpPort + 383; // 6379 for stable, 6381 for beta
        let redisClient = redis.createClient({url: `redis://127.0.0.1:${redisPort}`});
        await redisClient.connect();
        let store = new RedisStore({client: redisClient});
        let sessionMiddleware = session({
                                            store: store,
                                            secret: process.env.SECRET, // session secret
                                            resave: true,
                                            rolling: true,
                                            saveUninitialized: true,
                                            cookie: {
                                                maxAge: sessionIdlePeriod,
                                                sameSite: 'strict'
                                            }
                                        });
        if (isBetaServer) {
            const manifest = require("../public/resources/manifest.json");
            const betaManifest = {...manifest, name: "Graderoom Beta", short_name: "Graderoom Beta"};
            app.get("/public/resources/manifest.json", (req, res) => res.json(betaManifest));
        }
        // Before the session so a static file doesn't load and save one; theme CSS is tier-checked below
        const publicFiles = express.static("./public");
        app.use("/public/", (req, res, next) => req.path.startsWith("/css/themes/") ? next() : publicFiles(req, res, next));
        app.use(sessionMiddleware);
        app.use(passport.initialize());
        app.use(passport.session()); // persistent login sessions
        app.use(flash()); // use connect-flash for flash messages stored in session
        app.use("/public/css/themes/:theme/index.css$", (req, res, next) => {
            const attrs = donoAttributes(req.user?.donoData || []);
            if (Constants.themes.names.premium.includes(req.params.theme) && !attrs.premium) {
                return res.sendStatus(403);
            }
            next();
        });
        app.use("/public/css/themes/:theme/backgrounds/*", (req, res) => {
            return res.sendStatus(403);
        });
        app.use("/public/", publicFiles, (req, res) => res.sendStatus(404));

        // routes ======================================================================
        const fileRoutes = ["/sw.js", "/apple-touch-icon.png", "/robots.txt", "/favicon.ico"];
        app.use((req, res, next) => fileRoutes.includes(req.path) || req.path.startsWith("/theme/") ? next() : rateLimit(req, res, next));
        require("./routes.js")(app, passport); // load our routes and pass in our app and fully configured
                                               // passport

        // launch ======================================================================

        const httpServer = http.createServer(app);
        const {Server} = require("socket.io");
        const io = new Server(httpServer);
        const wrap = middleware => (socket, next) => middleware(socket.request, {}, next);
        io.use(wrap(sessionMiddleware));
        io.use(wrap(passport.initialize()));
        io.use(wrap(passport.session()));
        io.use((socket, next) => {
            if (socket.request.user) {
                next();
            } else {
                next(new Error('unauthorized'))
            }
        });
        require("./sockets").sockets(io);
        require("./socketManager").setIo(io);
        httpServer.listen(httpPort, productionEnv ? "127.0.0.1" : undefined, () => {
            if (process.platform === "win32") { // If on windows print ip for testing mobile app locally (mac ppl can comment this out when test)
                "use strict";

                const {networkInterfaces} = require("os");

                const nets = networkInterfaces();
                const results = {};

                for (const name of Object.keys(nets)) {
                    for (const net of nets[name]) {
                        // Skip over non-IPv4 and internal (i.e. 127.0.0.1) addresses
                        if (net.family === "IPv4" && !net.internal) {
                            if (!results[name]) {
                                results[name] = [];
                            }
                            results[name].push(net.address);
                        }
                    }
                }

                console.log("Server IPs: ");
                console.table(results);
            }
            console.log("HTTP Server running on port " + httpPort);
        });
    });
});
