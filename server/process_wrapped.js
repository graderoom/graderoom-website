const db = require("./dbClient");

db.config(process.argv[2], undefined, process.argv[3] === "true")
    .then(() => db.buildWrapped())
    .then(res => {
        console.log(res.success ? "Recap build done" : "Recap build failed", res.data?.message ?? "");
        process.exit(res.success ? 0 : 1);
    });
