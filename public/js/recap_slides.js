// The slides of a Recap story, in order. Names come from teachers, so they only ever go in as text.
// has: whether this story gets the slide. gate: it can't be left forward until ctx.done()
window.RecapSlides = (() => {
    const {move, rise, slap, frames, fit, make} = Recap;

    const {semesterName} = RecapShare;

    // The same scatter every time, so a replay looks like the same pile
    function seeded(n) {
        let x = Math.sin(n * 127.1) * 43758.5453;
        return x - Math.floor(x);
    }

    // Headline and line at the top of a slide
    function heading(big, line) {
        let box = make("div", "rc-heading");
        box.append(make("div", "rc-big", big), make("div", "rc-line", line));
        return box;
    }

    // Composition notebook marble: smooth noise cut to black and white. Drawn once, since redrawing it during the page turn stutters
    let marble;

    function drawMarble() {
        if (marble) return marble;
        let W = 360, H = 800, side = 64;
        let grid = Array.from({length: side * side}, (_, i) => seeded(i + 1));
        let ease = (t) => t * t * (3 - 2 * t);
        let noise = (x, y) => {
            let x0 = Math.floor(x), y0 = Math.floor(y), fx = ease(x - x0), fy = ease(y - y0);
            let at = (i, j) => grid[(y0 + j) % side * side + (x0 + i) % side];
            return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
        };
        marble = make("canvas", "rc-marble");
        marble.width = W;
        marble.height = H;
        let ctx = marble.getContext("2d"), image = ctx.createImageData(W, H);
        for (let y = 0, i = 0; y < H; y++) {
            for (let x = 0; x < W; x++, i += 4) {
                let n = (noise(x / 24, y / 24) + noise(x / 11 + 9, y / 11 + 5) / 2 + noise(x / 5 + 3, y / 5 + 7) / 4) / 1.75;
                image.data[i] = image.data[i + 1] = image.data[i + 2] = Math.max(17, Math.min(250, (n - 0.49) * 9000 + 128));
                image.data[i + 3] = 255;
            }
        }
        ctx.putImageData(image, 0, 0);
        return marble;
    }

    const cover = {
        id: "cover",
        has: () => true,
        render(story, {options, forward}) {
            let label = make("div", "rc-label"), open = make("button", "rc-open", "Tap to open");
            label.append(make("div", "rc-big", semesterName(story)));
            if (story.name) label.append(make("div", "rc-hand rc-ruled", story.name));
            label.append(make("div", "rc-hand rc-ruled", "Everything that happened"));
            open.onclick = forward;
            let parts = [drawMarble(), make("div", "rc-spine"), label, open];
            if (options.semesters.length > 1) {
                let picker = make("select", "rc-picker");
                picker.ariaLabel = "Semester";
                for (let s of options.semesters) {
                    let here = s.term === story.term && s.semester === story.semester;
                    picker.append(new Option(semesterName(s), s.term + s.semester, here, here));
                }
                picker.onchange = () => options.onPick(picker.value);
                parts.push(picker);
            }
            return parts;
        },
        enter(el) {
            fit(el.querySelector(".rc-hand"), 8, 4, 10);
            slap(el.querySelector(".rc-label"), 250, -2);
            rise(el.querySelector(".rc-open"), 900);
        }
    };

    const pile = {
        id: "pile",
        has: () => true,
        render({pile, since}) {
            let box = heading("assignments.", `About ${pile.perWeek} a week, every week since ${since}.`), sheets = make("div", "rc-sheets");
            let count = make("div", "rc-big rc-count", "0");
            count.dataset.say = pile.count;
            sheets.ariaHidden = "true";
            box.prepend(count);
            return [sheets, box];
        },
        enter(el, {pile}, {stage, color}) {
            let shown = Math.min(200, pile.count), W = stage.clientWidth, H = stage.clientHeight, w = W * 0.17;
            let owners = pile.classes.flatMap(c => Array(c.count).fill(c.classIndex));
            let order = owners.map((_, i) => i).sort((a, b) => seeded(a) - seeded(b));
            let sheets = el.querySelector(".rc-sheets"), count = el.querySelector(".rc-count");
            for (let i = 0; i < shown; i++) {
                let sheet = make("div", "rc-sheet");
                sheet.style.setProperty("--c", color(owners[order[i]]));
                let x = seeded(i) * (W + w) - w, y = H - w * 0.9 - i / shown * H * 0.4 + (seeded(i + 50) - 0.5) * w * 0.5, turn = (seeded(i + 90) - 0.5) * 80;
                sheets.append(sheet);
                move(sheet, [{transform: `translate(${x}px, ${-w * 2}px) rotate(${turn * 3}deg)`}, {transform: `translate(${x}px, ${y}px) rotate(${turn}deg)`}],
                    {duration: 620, delay: 300 + 2600 * Math.pow(i / shown, 0.7), easing: "cubic-bezier(.5,0,.9,.6)"});
            }
            count.textContent = pile.count;
            fit(count, 36, 12);
            fit(el.querySelector(".rc-big:not(.rc-count)"), 11.5, 8);
            // Counts the sheets as they land
            frames(3500, t => count.textContent = t === 1 ? pile.count : Math.round(pile.count * Math.min(1, Math.pow(Math.max(0, t * 3500 - 700) / 2700, 1 / 0.7))));
            rise(el.querySelector(".rc-line"), 3400);
        }
    };

    const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
    const word = (n) => NUMBERS[n] ?? String(n);
    const capital = (text) => text[0].toUpperCase() + text.slice(1);
    // Dates arrive as yyyy-mm-dd, which Date would read as UTC
    const parseDate = (iso) => new Date(`${iso}T00:00:00`);
    const shortDate = (iso) => parseDate(iso).toLocaleDateString("en-US", {month: "short", day: "numeric"});

    function svg(tag, attributes, ...children) {
        let el = document.createElementNS("http://www.w3.org/2000/svg", tag);
        Object.entries(attributes).forEach(([key, value]) => el.setAttribute(key, value));
        el.append(...children);
        return el;
    }

    // A pen line that can be drawn on from start to end, with `move` on its dash offset
    const pen = (d, color, width) => svg("path", {
        d, stroke: color, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round", fill: "none", pathLength: 1, "stroke-dasharray": "1 1.1"
    });
    const drawnTo = (part) => ({strokeDashoffset: 1.05 * (1 - part)});
    const drawOn = (path, timing) => move(path, [drawnTo(0), drawnTo(1)], timing);

    // Black or white, whichever reads better on a color
    function inkOn(color) {
        let ctx = make("canvas").getContext("2d");
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        let [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#111" : "#fff";
    }

    const week = {
        id: "week",
        has: (story) => story.week,
        render({week}, {color}) {
            let {busiest, count, days} = week;
            let weekday = parseDate(busiest.date).toLocaleDateString("en-US", {weekday: "long"});
            let line = `${count} things due in ${word(days.length)} days.`;
            if (busiest.count === count) line += ` All of them on ${weekday}.`;
            else if (busiest.count > 1) line += ` ${capital(word(busiest.count))} of them on ${weekday}.`;
            let calendar = make("div", "rc-calendar"), columns = make("div", "rc-columns");
            columns.style.setProperty("--days", days.length);
            for (let day of days) {
                let date = parseDate(day.date), column = make("div", "rc-day");
                column.append(make("div", "rc-date", `${"SMTWTFS"[date.getDay()]} ${date.getDate()}`));
                for (let item of day.items) {
                    let note = make("div", "rc-note"), background = color(item.classIndex);
                    note.style.background = background;
                    note.style.color = inkOn(background);
                    note.append(make("span", "rc-hand", item.name));
                    column.append(note);
                }
                if (day.more) column.append(make("div", "rc-note rc-more", `+${day.more}`));
                columns.append(column);
            }
            calendar.append(make("div", "rc-month", parseDate(week.start).toLocaleDateString("en-US", {month: "long"})), columns);
            return [heading(`The week of ${shortDate(week.start)} tried to end you.`, line), calendar];
        },
        enter(el) {
            let calendar = el.querySelector(".rc-calendar"), notes = [...el.querySelectorAll(".rc-note")];
            fit(el.querySelector(".rc-big"), 11.5, 7, 21);
            rise(el.querySelector(".rc-big"));
            notes.forEach((note, i) => slap(note, 700 + i * 190, (seeded(i + 7) - 0.5) * 14));
            let last = 700 + notes.length * 190;
            move(calendar, [0, -1.5, 1.5, -2, 2, -1, 0].map(d => ({transform: `rotate(${d}deg)`})), {duration: 420, delay: last - 190, easing: "linear", fill: "none"});
            move(calendar, [{transform: "none"}, {transform: "rotate(13deg)", offset: 0.45}, {transform: "rotate(6deg)", offset: 0.75}, {transform: "rotate(8deg)"}],
                {duration: 900, delay: last + 350, easing: "ease-in-out", fill: "forwards"});
            rise(el.querySelector(".rc-line"), last + 500);
        }
    };

    const GRAPHS = {
        comeback: (g) => ["Then there was {class}.", `Up ${g.change} points in ${word(g.weeks)} week${g.weeks === 1 ? "" : "s"}.`, "Comeback"],
        finish: (g) => ["{class} closed strong.", `Up ${g.change} points in the final ${word(g.weeks)} weeks.`, "Strong finish"],
        run: (g) => ["You could not miss in {class}.", `${capital(word(g.run))} perfect scores in a row.`, "Perfect run"],
        steady: (g) => ["Nothing shook {class}.", `It barely moved after ${g.settled}.`, "Rock solid"]
    };

    // A smooth line through the points that never bulges past one, so the lowest point drawn is the real one
    function smooth(points) {
        let n = points.length, slope = [], tangent = [];
        for (let i = 0; i < n - 1; i++) slope.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
        for (let i = 0; i < n; i++) {
            let a = slope[i - 1] ?? slope[i], b = slope[i] ?? slope[i - 1];
            tangent.push(a * b <= 0 ? 0 : 2 * a * b / (a + b));
        }
        return points.map(([x, y], i) => {
            if (!i) return `M${x} ${y}`;
            let [px, py] = points[i - 1], third = (x - px) / 3;
            return `C${px + third} ${py + third * tangent[i - 1]} ${x - third} ${y - third * tangent[i]} ${x} ${y}`;
        }).join("");
    }

    const graph = {
        id: "graph",
        has: (story) => story.graph,
        render({graph}) {
            let [title, line, stamp] = GRAPHS[graph.kind](graph);
            let parts = [heading(title.replace("{class}", () => graph.className), line)];
            if (graph.kind === "run") {
                let marks = make("div", "rc-marks");
                marks.ariaHidden = "true";
                for (let i = 0; i < Math.min(graph.run, 20); i++) marks.append(svg("svg", {viewBox: "0 0 100 100"}, pen("M12 56 C22 62 30 74 36 86 C46 54 64 28 92 10", "#d3261f", 11)));
                parts.push(marks);
            } else {
                let low = Math.min(...graph.points.map(p => p.percent)), high = Math.max(...graph.points.map(p => p.percent));
                // A steady class stays a nearly level line instead of being stretched to fill the page
                let range = Math.max(high - low, graph.kind === "steady" ? 30 : 1), middle = (high + low) / 2;
                let place = ({x, percent}) => [7 + x * 85, 40 - (percent - middle) / range * 56];
                parts.push(svg("svg", {viewBox: "0 0 100 100", class: "rc-plot", "aria-hidden": "true"}, pen(smooth(graph.points.map(place)), "#1a3fae", 2.6)));
                if (graph.low) {
                    let [x, y] = place(graph.low), end = place(graph.points.at(-1));
                    let label = make("div", "rc-tag rc-hand rc-low", `${graph.low.percent}%, ${shortDate(graph.low.date)}`), last = make("div", "rc-tag rc-hand rc-final", `${graph.final}%`);
                    label.style.cssText = `left: ${Math.min(50, Math.max(4, x - 22))}cqw; top: calc(37cqh + ${y + 4}cqw)`;
                    last.style.cssText = `right: ${100 - end[0] + 5}cqw; top: calc(37cqh + ${end[1] - 9}cqw)`;
                    label.dataset.x = x;
                    parts.push(label, last);
                }
            }
            parts.push(make("div", "rc-stamp", stamp));
            return parts;
        },
        enter(el, {graph}, ctx) {
            let big = el.querySelector(".rc-big"), path = el.querySelector(".rc-plot path"), done = 1900;
            fit(big, 11.5, 6, 20);
            rise(big);
            if (graph.kind === "run") {
                el.querySelectorAll(".rc-marks svg").forEach((mark, i) => drawOn(mark.firstChild, {duration: 220, delay: 600 + i * 170, easing: "ease-out"}));
                done = 700 + Math.min(graph.run, 20) * 170;
            } else if (graph.low) {
                // Down to the lowest point, a pause, then back up
                let x = Number(el.querySelector(".rc-low").dataset.x), length = path.getTotalLength(), from = 0, to = 1;
                for (let i = 0; i < 20; i++) {
                    let middle = (from + to) / 2;
                    if (path.getPointAtLength(length * middle).x < x) from = middle; else to = middle;
                }
                move(path, [{...drawnTo(0), easing: "ease-in"}, {...drawnTo(from), offset: 0.375}, {...drawnTo(from), offset: 0.65, easing: "ease-out"}, drawnTo(1)],
                    {duration: 3200, delay: 600, easing: "linear"});
                rise(el.querySelector(".rc-low"), 1700);
                rise(el.querySelector(".rc-final"), 3600);
                done = 3900;
            } else {
                drawOn(path, {duration: 1200, delay: 600, easing: "ease-in-out"});
            }
            slap(el.querySelector(".rc-stamp"), done + 200, -9);
            rise(el.querySelector(".rc-line"), done + 400);
        }
    };

    const mover = {
        id: "mover",
        has: (story) => story.mover,
        render({mover}) {
            let paper = make("div", "rc-paper"), score = make("div", "rc-score"), text = `${mover.gotten}/${mover.possible}`, number = make("span", "rc-hand", text);
            number.style.fontSize = `${Math.min(15, 75 / text.length)}cqw`;
            score.append(number, svg("svg", {viewBox: "0 0 100 70", preserveAspectRatio: "none", "aria-hidden": "true"},
                pen("M60 5 C20 0 2 18 5 38 S40 70 68 63 S102 30 88 14 S48 0 28 10", "#d3261f", 3)));
            paper.append(make("div", "rc-paper-name", mover.name), make("div", "rc-paper-class", mover.className), score);
            [92, 78, 86, 40, 94, 70, 88, 55].forEach(width => paper.append(Object.assign(make("div", "rc-rule"), {style: `width: ${width}%`})));
            return [heading(mover.continues ? "This one did a lot of the lifting." : "This one carried its weight.",
                `Without it, you'd have finished ${mover.className} ${mover.change} point${mover.change === 1 ? "" : "s"} lower.`), paper];
        },
        enter(el) {
            fit(el.querySelector(".rc-big"), 11.5, 7, 28);
            rise(el.querySelector(".rc-big"));
            move(el.querySelector(".rc-paper"), [{transform: "translateY(90cqh) rotate(16deg)"}, {transform: "rotate(-4deg)"}], {duration: 800, delay: 400});
            move(el.querySelector(".rc-score span"), [{opacity: 0, transform: "scale(.6)"}, {opacity: 1, transform: "rotate(-6deg)"}], {duration: 250, delay: 1500});
            drawOn(el.querySelector("path"), {duration: 700, delay: 1850, easing: "ease-in-out"});
            rise(el.querySelector(".rc-line"), 2600);
        }
    };

    // Two letters for each runner. Names that start alike use the initials of their first two words, then their number
    function runnerNames(names) {
        let choices = names.map((name, i) => [name.slice(0, 2), name.split(/\s+/).slice(0, 2).map(w => w[0]).join(""), String(i + 1)].map(s => s.toUpperCase()));
        let count = (list, value) => list.filter(v => v === value).length;
        return choices.map(([start, initials, number]) => {
            if (count(choices.map(c => c[0]), start) === 1) return start;
            return initials.length === 2 && count(choices.map(c => c[1]), initials) === 1 && !choices.some(c => c[0] === initials && c[1] !== initials) ? initials : number;
        });
    }

    const race = {
        id: "race",
        gate: true,
        has: (story) => story.race,
        render({race}, {color}) {
            let track = make("div", "rc-track"), tokens = runnerNames(race.lanes.map(l => l.className));
            track.style.setProperty("--lanes", race.lanes.length);
            race.lanes.forEach(({className, classIndex}, i) => {
                let lane = make("button", "rc-lane"), runner = make("span", "rc-runner", tokens[i]);
                lane.ariaLabel = className;
                runner.style.background = color(classIndex);
                runner.style.color = inkOn(color(classIndex));
                lane.append(runner, make("span", "rc-lane-name", className));
                track.append(lane);
            });
            track.append(make("div", "rc-finish"));
            return [heading("Which class finished on top?", "Pick a lane to start the race."), track, make("button", "rc-just-race", "Just race")];
        },
        enter(el, {race}, ctx) {
            let {lanes, winners, weeks} = race, buttons = [...el.querySelectorAll(".rc-lane")], runners = [...el.querySelectorAll(".rc-runner")];
            let big = el.querySelector(".rc-big"), line = el.querySelector(".rc-line"), skip = el.querySelector(".rc-just-race");
            rise(big);
            let names = [...el.querySelectorAll(".rc-lane-name")], size = Math.min(...names.map(name => fit(name, 3.5, 2.2)));
            names.forEach(name => name.style.fontSize = `${size}cqw`);
            runners.forEach((runner, i) => rise(runner, 200 + i * 80));

            // A class's grade partway between two weeks, or null before its first
            let gradeAt = ({percents}, t) => {
                let week = Math.min(weeks - 2, Math.floor(t * (weeks - 1))), part = t * (weeks - 1) - week;
                let from = percents[week], to = percents[week + 1];
                return from === null ? (part === 1 ? to : null) : from + (to - from) * part;
            };
            let run = (guess) => {
                buttons.forEach(button => button.ariaDisabled = "true");
                buttons[guess]?.classList.add("rc-picked");
                skip.remove();
                runners.forEach(runner => runner.getAnimations().forEach(a => a.cancel()));
                let track = el.querySelector(".rc-track"), finish = el.querySelector(".rc-finish").getBoundingClientRect().bottom;
                let distance = runners[0].getBoundingClientRect().top - finish;
                frames(7000, t => {
                    let grades = lanes.map(lane => gradeAt(lane, t)), lead = Math.max(...grades.filter(g => g !== null));
                    runners.forEach((runner, i) => {
                        // Everyone advances with the weeks, held back by how far they are behind the leader
                        let along = grades[i] === null ? 0 : Math.max(0, t - (lead - grades[i]) * 0.026 * Math.min(1, t * 4));
                        runner.style.transform = `translateY(${-along * distance}px)`;
                    });
                    big.textContent = `Week ${1 + Math.floor(t * (weeks - 1))}`;
                    let first = lanes[grades.indexOf(lead)];
                    line.textContent = first ? `${first.className} is ahead.` : "";
                }, () => {
                    let won = lanes.filter(lane => winners.includes(lane.classIndex)), tie = won.length > 1;
                    let parts = [];
                    if (tie) parts.push(`${won.map(l => l.className).join(" and ")} tied.`);
                    let picked = lanes[guess]?.className;
                    if (winners.includes(lanes[guess]?.classIndex)) parts.push("You called it.");
                    else if (picked && picked !== race.passed) parts.push(`You picked ${picked}.`);
                    if (race.passed) parts.push(`It passed ${picked === race.passed ? "your pick, " : ""}${race.passed}${picked === race.passed ? "," : ""} right at the end.`);
                    big.textContent = tie ? "Photo finish!" : `${won[0].className} took it.`;
                    line.textContent = parts.join(" ");
                    fit(big, 9.6, 5, 12);
                    fit(line, 5, 3, 10);
                    buttons.forEach((button, i) => {
                        button.lastChild.textContent = `${lanes[i].final}%`;
                        fit(button.lastChild, 3.8, 2.4);
                        button.ariaLabel = `${lanes[i].className}, ${lanes[i].final}%`;
                        if (!winners.includes(lanes[i].classIndex)) return;
                        let base = runners[i].style.transform;
                        move(runners[i], [{transform: base}, {transform: `${base} scale(1.3)`}, {transform: base}], {duration: 600, iterations: 3});
                    });
                    ctx.say(`${big.textContent} ${line.textContent}`);
                    ctx.done();
                });
            };
            buttons.forEach((button, i) => button.onclick = (e) => {
                if (button.ariaDisabled === "true") return;
                e.stopPropagation(); // once the race is on, a tap on a lane turns the slide
                run(i);
            });
            skip.onclick = () => run();
        }
    };

    const type = {
        id: "type",
        has: () => true,
        render(story, {color, restart}) {
            let {name, color: background, draw} = RecapTypes[story.type.id], share = RecapShare.shareOfStudents(story);
            let card = make("button", "rc-card"), front = make("div", "rc-face rc-front"), back = make("div", "rc-face rc-back"), art = make("canvas", "rc-art"), buttons = make("div", "rc-buttons");
            art.width = 1040;
            art.height = 640;
            draw(art.getContext("2d"), 1040, 640, color);
            front.style.background = background;
            let foot = (left, right) => {
                let el = make("div", "rc-foot");
                el.append(make("span", "", left), make("span", "", right));
                return el;
            };
            front.append(make("div", "rc-type-name", name), art, make("div", "rc-foil"), foot(share ?? "", semesterName(story)));
            back.append(make("div", "rc-type-name", semesterName(story)));
            for (let [value, label] of RecapShare.stats(story)) {
                let row = make("div", "rc-stat");
                row.append(make("b", "", value), make("span", "", label));
                back.append(row);
            }
            back.append(foot("", "graderoom.me"));
            card.append(front, back);
            card.ariaLabel = `${name}. Flip the card`;
            card.onclick = () => card.classList.toggle("rc-flipped");
            let send = make("button", "rc-send", RecapShare.label()), again = make("button", "", "Watch again");
            send.onclick = () => RecapShare.share(story, send);
            again.onclick = restart;
            buttons.append(send, again);
            let title = heading("That makes you\u2026", "");
            title.lastChild.dataset.say = `${name}. ${share ?? ""}`;
            return [title, card, buttons];
        },
        enter(el, story, {color}) {
            let card = el.querySelector(".rc-card"), foil = el.querySelector(".rc-foil");
            RecapShare.prepare(story, color);
            fit(el.querySelector(".rc-front .rc-type-name"), 11, 6, 19);
            el.querySelectorAll(".rc-stat b").forEach(value => fit(value, 7, 3, 5));
            rise(el.querySelector(".rc-big"));
            move(card, [{transform: "translateY(90cqh) rotateY(-900deg) scale(.4)"}, {transform: "none"}], {duration: 1500, delay: 900, fill: "backwards"});
            rise(el.querySelector(".rc-buttons"), 2500);
            move(foil, [{backgroundPosition: "0% 0"}, {backgroundPosition: "100% 0"}], {duration: 5000, iterations: Infinity, direction: "alternate", easing: "ease-in-out"});
        }
    };

    return [cover, pile, week, graph, mover, race, type];
})();
