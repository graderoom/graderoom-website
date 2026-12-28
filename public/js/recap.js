// Plays a Recap story: slides, taps, keys, progress and the animation helpers the slides use
window.Recap = (() => {
    let stage, story, options, slides, index, current, frame = 0, turning = false;

    const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.getElementById("reduceMotion")?.disabled === false;

    // Animates an element, or jumps to the end when motion is reduced
    function move(el, frames, timing) {
        let animation = el.animate(frames, {fill: "both", easing: "cubic-bezier(.2,.9,.25,1)", ...timing, ...calm() ? {iterations: 1} : {}});
        if (calm()) animation.finish();
        return animation;
    }

    const rise = (el, delay = 0) => move(el, [{opacity: 0, transform: "translateY(6cqw)"}, {opacity: 1, transform: "none"}], {duration: 500, delay});

    // Lands an element like something slapped onto a page, turned by `turn` degrees
    const slap = (el, delay = 0, turn = 0) => move(el, [
        {opacity: 0, transform: `scale(2.6) rotate(${turn + 14}deg)`}, {opacity: 1, offset: 0.5}, {opacity: 1, transform: `scale(1) rotate(${turn}deg)`}
    ], {duration: 260, delay, easing: "ease-in"});

    // Calls fn with 0 to 1 over `ms`, then done
    function frames(ms, fn, done = () => {}) {
        if (calm()) {
            fn(1);
            return done();
        }
        let start = performance.now();
        let step = (now) => {
            let t = Math.min(1, Math.max(0, (now - start) / ms));
            fn(t);
            if (t < 1) frame = requestAnimationFrame(step); else done();
        };
        frame = requestAnimationFrame(step);
    }

    // Sets and returns the largest size, in cqw, at which the text fits its own width and `height` cqh.
    // Words only break when even the smallest size is too wide
    function fit(el, max, min, height = 100) {
        let limit = stage.clientHeight * height / 100;
        el.style.overflowWrap = "normal";
        for (let size = max; size >= min; size -= 0.2) {
            el.style.fontSize = `${size}cqw`;
            if (el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= limit) return size;
        }
        el.style.overflowWrap = "anywhere";
        return min;
    }

    function make(tag, className = "", text = "") {
        let el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== "") el.textContent = text;
        if (tag === "button") el.type = "button";
        return el;
    }

    const say = (text) => stage.querySelector(".rc-live").textContent = text;

    function show(next) {
        if (turning || next < 0 || next >= slides.length || next === index) return;
        cancelAnimationFrame(frame);
        let old = current, back = next < index, opening = index === 0 && next === 1;
        index = next;
        let slide = slides[index];
        let ctx = {
            stage, options, color: (classIndex) => options.colors[classIndex % options.colors.length] ?? "#7fd4ff", say, forward, restart: () => show(0),
            done: () => slide.finished = true
        };
        slide.finished = false;
        current = make("section", `rc-slide rc-${slide.id}`);
        current.append(...slide.render(story, ctx));
        let holder = stage.querySelector(".rc-slides");
        if (opening) holder.prepend(current); else holder.append(current);
        stage.querySelectorAll(".rc-bars i").forEach((bar, i) => bar.classList.toggle("on", i <= index));
        say([...current.querySelectorAll(".rc-big, .rc-line")].map(el => el.dataset.say ?? el.textContent).join(" "));
        slide.enter(current, story, ctx);
        if (!old) return;
        turning = true;
        let turn = opening
            ? move(old, [{transform: "none"}, {transform: "rotateY(-105deg)"}], {duration: 700, easing: "ease-in"})
            : move(current, [{transform: `translateX(${back ? -100 : 100}%)`}, {transform: "none"}], {duration: 380, fill: "backwards"});
        turn.finished.then(() => {
            old.remove();
            turning = false;
        }).catch(() => {}); // stopped mid-turn
    }

    function forward() {
        if (!slides[index].gate || slides[index].finished) show(index + 1);
    }

    function onClick(e) {
        if (e.target.closest("button:not([aria-disabled=true]), select")) return;
        let box = stage.getBoundingClientRect();
        if ((e.clientX - box.left) / box.width < 0.3) show(index - 1); else forward();
    }

    // On window, before the site's own shortcuts, which would act behind the story and swallow Enter on its buttons
    function onKey(e) {
        if (cardsDisplayed.at(-1) !== "recapDisplay" || e.key === "Escape") return;
        e.stopPropagation();
        if (e.target.closest?.("select")) return;
        if (e.key === "ArrowRight") forward();
        if (e.key === "ArrowLeft") show(index - 1);
    }

    function play(newStory, newStage, newOptions) {
        stop();
        story = newStory;
        stage = newStage;
        options = newOptions;
        slides = RecapSlides.filter(s => s.has(story)).map(s => ({...s}));
        let bars = make("div", "rc-bars"), close = make("button", "rc-close", "✕"), live = make("div", "rc-live sr-only"), nav = make("div", "rc-nav");
        bars.append(...slides.map(() => make("i")));
        bars.ariaHidden = "true";
        close.ariaLabel = "Close Recap";
        close.onclick = () => closeForm("recapDisplay");
        live.ariaLive = "polite";
        let previous = make("button", "sr-only", "Previous"), next = make("button", "sr-only", "Next");
        previous.onclick = () => show(index - 1);
        next.onclick = forward;
        nav.append(previous, next);
        stage.replaceChildren(make("div", "rc-slides"), bars, close, live, nav);
        stage.addEventListener("click", onClick);
        window.addEventListener("keydown", onKey, true);
        show(0);
    }

    function stop() {
        cancelAnimationFrame(frame);
        if (!stage) return;
        stage.removeEventListener("click", onClick);
        window.removeEventListener("keydown", onKey, true);
        stage.getAnimations({subtree: true}).forEach(a => a.cancel());
        stage.replaceChildren();
        stage = current = index = undefined;
        turning = false;
    }

    return {play, stop, move, rise, slap, frames, fit, make, calm};
})();
