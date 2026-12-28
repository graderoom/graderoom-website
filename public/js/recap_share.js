// Each type's name, card color and drawing. The card and the share image both draw from here, so they always match.
// draw fills a w by h canvas area; color gives a class's color
window.RecapTypes = (() => {
    const RED = "#d3261f", INK = "#111", PAPER = "#fffdf4";

    function stroke(ctx, color, width, path, dash = []) {
        ctx.beginPath();
        path();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = dash.length ? "butt" : "round";
        ctx.lineJoin = "round";
        ctx.setLineDash(dash);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    function disc(ctx, x, y, r, fill, border = r * 0.16) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 7);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = border;
        ctx.stroke();
    }

    function turned(ctx, x, y, degrees, fn) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(degrees * Math.PI / 180);
        fn();
        ctx.restore();
    }

    // Two halves of finish tape, checkered, flying apart
    function tape(ctx, w, squares, flip) {
        let size = w * 0.07;
        for (let i = 0; i < squares; i++) {
            for (let j = 0; j < 3; j++) {
                ctx.fillStyle = (i + j) % 2 ? INK : PAPER;
                ctx.fillRect(flip * i * size - (flip < 0 ? size : 0), (j - 1.5) * size, size + 1, size + 1);
            }
        }
    }

    const road = (ctx, w, h) => () => {
        ctx.moveTo(-0.05 * w, 0.36 * h);
        ctx.bezierCurveTo(0.14 * w, 0.23 * h, 0.24 * w, 0.83 * h, 0.42 * w, 0.83 * h);
        ctx.bezierCurveTo(0.6 * w, 0.83 * h, 0.66 * w, 0.33 * h, 1.05 * w, 0.06 * h);
    };

    return {
        comeback: {
            name: "The Comeback Kid", color: "#ffe14d", draw(ctx, w, h) {
                stroke(ctx, RED, h * 0.2, road(ctx, w, h));
                stroke(ctx, INK, h * 0.02, road(ctx, w, h), [h * 0.07, h * 0.05]);
            }
        },
        finisher: {
            name: "The Strong Finisher", color: "#ff8f5a", draw(ctx, w, h) {
                turned(ctx, w * 0.36, h * 0.52, 16, () => tape(ctx, w, 8, -1));
                turned(ctx, w * 0.64, h * 0.52, -16, () => tape(ctx, w, 8, 1));
                [[-0.09, -0.22, -30], [0, -0.32, 0], [0.09, -0.22, 30], [-0.08, 0.2, 30], [0.08, 0.2, -30]].forEach(([x, y, a]) =>
                    turned(ctx, w * (0.5 + x), h * (0.55 + y), a, () => stroke(ctx, INK, h * 0.03, () => { ctx.moveTo(0, -h * 0.07); ctx.lineTo(0, h * 0.07); })));
            }
        },
        perfect: {
            name: "The Perfect Score Machine", color: "#ff7ab8", draw(ctx, w, h) {
                [[0.36, 0.54, -13], [0.63, 0.52, 11], [0.5, 0.44, -3]].forEach(([x, y, a]) => turned(ctx, w * x, h * y, a, () => {
                    ctx.fillStyle = PAPER;
                    ctx.fillRect(-w * 0.17, -h * 0.4, w * 0.34, h * 0.8);
                    ctx.strokeStyle = INK;
                    ctx.lineWidth = h * 0.012;
                    ctx.strokeRect(-w * 0.17, -h * 0.4, w * 0.34, h * 0.8);
                    ctx.fillStyle = "#d5d3cc";
                    [0.08, 0.17, 0.26].forEach((line, i) => ctx.fillRect(-w * 0.13, h * line, w * [0.26, 0.2, 0.23][i], h * 0.025));
                    ctx.fillStyle = RED;
                    ctx.font = `400 ${h * 0.23}px "Gochi Hand", cursive`;
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText("100", 0, -h * 0.17);
                    stroke(ctx, RED, h * 0.016, () => ctx.ellipse(0, -h * 0.17, w * 0.13, h * 0.15, -0.1, 0, 6.1));
                }));
            }
        },
        frontrunner: {
            name: "The Front Runner", color: "#7fd4ff", draw(ctx, w, h) {
                [0.2, 0.4, 0.6, 0.8].forEach(y => stroke(ctx, PAPER, h * 0.018, () => { ctx.moveTo(0, h * y); ctx.lineTo(w, h * y); }));
                [[0.12, 0.3, 0.08], [0.2, 0.7, 0.08], [0.06, 0.5, 0.08]].forEach(([x, y, r]) => disc(ctx, w * x, h * y, h * r, PAPER));
                [0.38, 0.5, 0.62].forEach((y, i) => stroke(ctx, INK, h * 0.025, () => { ctx.moveTo(w * [0.44, 0.36, 0.44][i], h * y); ctx.lineTo(w * 0.6, h * y); }));
                disc(ctx, w * 0.78, h * 0.5, h * 0.22, "#ffe14d");
            }
        },
        streak: {
            name: "The Iron Streak", color: "#b8c0cc", draw(ctx, w, h) {
                stroke(ctx, INK, h * 0.03, () => { ctx.moveTo(0, h * 0.5); ctx.lineTo(w, h * 0.5); });
                [0, 1, 2, 3, 4].forEach(i => turned(ctx, w * (0.1 + i * 0.2), h * (0.5 + (i % 2 ? 0.05 : -0.05)), i % 2 ? 4 : -4, () => {
                    let s = w * 0.082;
                    ctx.fillStyle = PAPER;
                    ctx.fillRect(-s, -s, s * 2, s * 2);
                    ctx.fillStyle = RED;
                    ctx.fillRect(-s, -s, s * 2, s * 0.5);
                    ctx.strokeStyle = INK;
                    ctx.lineWidth = h * 0.016;
                    ctx.strokeRect(-s, -s, s * 2, s * 2);
                    stroke(ctx, INK, h * 0.03, () => { ctx.moveTo(-s * 0.45, s * 0.2); ctx.lineTo(-s * 0.1, s * 0.6); ctx.lineTo(s * 0.5, -s * 0.2); });
                }));
            }
        },
        steady: {
            name: "The Steady Hand", color: "#b5f06c", draw(ctx, w, h) {
                [0.2, 0.35, 0.5, 0.65, 0.8].forEach(y => stroke(ctx, "#ffffff99", h * 0.008, () => { ctx.moveTo(0, h * y); ctx.lineTo(w, h * y); }));
                stroke(ctx, "#1a3fae", h * 0.045, () => { ctx.moveTo(-w * 0.05, h * 0.65); ctx.lineTo(w * 0.64, h * 0.65); });
                turned(ctx, w * 0.65, h * 0.65, -42, () => {
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    ctx.lineTo(w * 0.08, -h * 0.06);
                    ctx.lineTo(w * 0.42, -h * 0.06);
                    ctx.lineTo(w * 0.42, h * 0.06);
                    ctx.lineTo(w * 0.08, h * 0.06);
                    ctx.closePath();
                    ctx.fillStyle = PAPER;
                    ctx.fill();
                    ctx.strokeStyle = INK;
                    ctx.lineWidth = h * 0.02;
                    ctx.lineJoin = "round";
                    ctx.stroke();
                    ctx.fillStyle = "#1a3fae";
                    ctx.fillRect(w * 0.12, -h * 0.05, w * 0.29, h * 0.1);
                });
            }
        },
        juggler: {
            name: "The Juggler", color: "#c4a5ff", draw(ctx, w, h, color) {
                stroke(ctx, INK, h * 0.012, () => ctx.ellipse(w * 0.5, h * 0.86, w * 0.36, h * 0.66, 0, Math.PI, 0), [h * 0.04, h * 0.04]);
                [0.04, 0.27, 0.5, 0.73, 0.96].forEach((t, i) => {
                    let angle = Math.PI * (1 + t);
                    disc(ctx, w * (0.5 + 0.36 * Math.cos(angle)), h * (0.86 + 0.66 * Math.sin(angle)), h * 0.12, color(i));
                });
            }
        }
    };
})();

// The picture students send to friends. It is only given the type, the semester and the card's stats, so no grade or name can end up on it
window.RecapShare = (() => {
    const W = 1080, H = 1920;
    let image, sharing = false;

    const semesterName = ({term, semester}) => semester === "S1" ? `Fall 20${term.slice(0, 2)}` : `Spring 20${term.slice(3)}`;
    const shareOfStudents = ({type}) => type.share === null ? null : `${type.share ? `${type.share}%` : "Under 1%"} of students`;

    // The card's stats, leaving out any there is nothing to say about
    function stats({stats}) {
        let plural = (n, one, many) => n === 1 ? one : many;
        return [
            [stats.assignments, plural(stats.assignments, "assignment", "assignments")], [stats.worstWeek, "due in one week"],
            [stats.perfect, plural(stats.perfect, "perfect score", "perfect scores")], [stats.days, plural(stats.days, "day on Graderoom", "days on Graderoom")],
            [stats.topClass, "top class"]
        ].filter(([value]) => value).map(([value, label]) => [String(value), label]);
    }

    const usesShareSheet = () => matchMedia("(pointer: coarse)").matches && !!navigator.canShare
        && navigator.canShare({files: [new File([""], "x.png", {type: "image/png"})]});
    const label = () => usesShareSheet() ? "Share card" : "Copy card";

    // Breaks text into lines no wider than `width` at the largest size that takes at most `most` lines
    function wrap(ctx, text, width, size, most) {
        for (; ; size -= 4) {
            ctx.font = `400 ${size}px "Bowlby One", sans-serif`;
            let lines = [""];
            for (let word of text.split(" ")) {
                let longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
                if (ctx.measureText(longer).width <= width || !lines.at(-1)) lines[lines.length - 1] = longer; else lines.push(word);
            }
            if (size <= 28 || lines.length <= most && lines.every(l => ctx.measureText(l).width <= width)) return {lines, size};
        }
    }

    function draw({type, term, semester, rows, share}, color) {
        let canvas = document.createElement("canvas"), ctx = canvas.getContext("2d"), {name, color: background, draw: drawing} = RecapTypes[type];
        canvas.width = W;
        canvas.height = H;
        ctx.fillStyle = "#0f3b36";
        ctx.fillRect(0, 0, W, H);

        let x = 110, y = 130, w = W - 220, h = 1010;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 56);
        ctx.clip();
        ctx.fillStyle = background;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = "#111";
        ctx.textBaseline = "top";
        let title = wrap(ctx, name, w - 130, 124, 3);
        title.lines.forEach((l, i) => ctx.fillText(l, x + 65, y + 65 + i * title.size));
        ctx.translate(x, y + 385);
        drawing(ctx, w, 500, color);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        let foil = ctx.createLinearGradient(x, y, x + w, y + h);
        for (let i = 0; i <= 12; i++) foil.addColorStop(i / 12, ["#ff8fd0", "#8fe6ff", "#b7ff9a", "#fff39a"][i % 4]);
        ctx.globalCompositeOperation = "color-burn";
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = foil;
        ctx.fillRect(x, y, w, h);
        ctx.restore();

        ctx.textBaseline = "alphabetic";
        ctx.font = "700 38px \"Work Sans\", sans-serif";
        ctx.fillStyle = "#111";
        if (share) ctx.fillText(share, x + 65, y + h - 55);
        ctx.textAlign = "right";
        ctx.fillText(semesterName({term, semester}), x + w - 65, y + h - 55);

        rows.forEach(([value, text], i) => {
            let line = 1240 + i * 104;
            ctx.fillStyle = "#fff";
            ctx.textAlign = "right";
            ctx.font = "500 42px \"Work Sans\", sans-serif";
            ctx.fillText(text, x + w, line);
            let room = w - ctx.measureText(text).width - 40;
            ctx.textAlign = "left";
            // Long class names shrink, and as a last resort are cut
            let {size} = wrap(ctx, value, room, 66, 1);
            ctx.font = `400 ${size}px "Bowlby One", sans-serif`;
            while (ctx.measureText(value).width > room) value = `${value.replace(/\u2026$/, "").slice(0, -1)}\u2026`;
            ctx.fillText(value, x, line);
            ctx.fillStyle = "#fff3";
            ctx.fillRect(x, line + 28, w, 3);
        });
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.font = "700 44px \"Work Sans\", sans-serif";
        ctx.fillText("graderoom.me", W / 2, H - 80);
        return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    }

    // Drawn ahead of the tap: phones only open the share sheet right after one
    function prepare(story, color) {
        image = draw({type: story.type.id, term: story.term, semester: story.semester, rows: stats(story), share: shareOfStudents(story)}, color);
        return image;
    }

    async function send(done) {
        let blob = image;
        try {
            if (usesShareSheet()) {
                await navigator.share({files: [new File([await blob], "graderoom-recap.png", {type: "image/png"})]});
                return;
            }
            if (navigator.clipboard?.write && window.ClipboardItem) {
                // Safari needs the ClipboardItem made right away, with the picture still pending
                await navigator.clipboard.write([new ClipboardItem({"image/png": blob})]);
                return done("Copied!");
            }
        } catch (e) {
            if (e.name === "AbortError") return;
            if (usesShareSheet()) return done("Couldn't share");
        }
        let link = document.createElement("a");
        link.href = URL.createObjectURL(await blob);
        link.download = "graderoom-recap.png";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        done("Downloaded");
    }

    async function share(story, button) {
        if (sharing) return;
        sharing = true;
        await send(text => {
            button.textContent = text;
            setTimeout(() => button.textContent = label(), 2000);
        }).finally(() => sharing = false);
    }

    return {prepare, share, label, stats, shareOfStudents, semesterName};
})();
