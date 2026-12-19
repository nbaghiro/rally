/**
 * The hero's scripted duel, the site's only script. It types answers on the phone's keypad,
 * gets one wrong now and then to show the one-second lock, and moves both scores towards 20,
 * then starts again. It's an animation over fixed questions, not a match. With reduced motion
 * it never starts, and it stops if reduced motion is turned on while it runs.
 */

export const QUESTIONS: readonly (readonly [string, string])[] = [
    ["47 × 6", "282"],
    ["63 + 29", "92"],
    ["144 ÷ 12", "12"],
    ["85 − 38", "47"],
    ["17 × 4", "68"],
    ["256 + 179", "435"],
    ["91 − 47", "44"],
    ["13 × 13", "169"],
    ["108 ÷ 9", "12"],
    ["38 + 47", "85"],
    ["72 ÷ 8", "9"],
    ["8 × 27", "216"],
];

export const START = { you: 12, opp: 10, seconds: 52, combo: 3 } as const;
export const TARGET = 20;
export const DURATION = 90;

/** "0:52" for 52 seconds, as the duel clock shows it. */
export function clock(seconds: number): string {
    return `0:${String(seconds).padStart(2, "0")}`;
}

/** A wrong digit for the last place of an answer, never the right one. */
export function wrongDigit(right: string): string {
    return String((Number(right) + 3) % 10);
}

function restart(element: Element, name: string): void {
    element.classList.remove(name);
    // Reading the layout makes the browser apply the removal before the class goes back on.
    if (element instanceof HTMLElement) element.getBoundingClientRect();
    element.classList.add(name);
}

export function playHeroDuel(root: HTMLElement): void {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) return;

    const part = <T extends Element = HTMLElement>(name: string): T => {
        const found = root.querySelector<T>(`[data-part="${name}"]`);
        if (!found) throw new Error(`The hero duel needs ${name}.`);
        return found;
    };
    const timer = part("timer");
    const tbar = part("tbar");
    const youScore = part("you");
    const oppScore = part("opp");
    const laneYou = [...part("lane-you").children];
    const laneOpp = [...part("lane-opp").children];
    const combo = part("combo");
    const comboText = part("combo-text");
    const last = part("last");
    const expr = part("expr");
    const answer = part("answer");
    const box = part("answer-box");
    const hint = part("hint");
    const pad = part("pad");
    const keys = [...pad.querySelectorAll<HTMLElement>(".key")];
    const floatYou = root.querySelector<HTMLElement>('[data-part="float-you"]');
    const barYou = root.querySelector<HTMLElement>('[data-part="bar-you"]');
    const barOpp = root.querySelector<HTMLElement>('[data-part="bar-opp"]');

    let you: number = START.you;
    let opp: number = START.opp;
    let seconds: number = START.seconds;
    let streak: number = START.combo;
    let asked = 0;
    let done = false;
    let stopped = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const later = (run: () => void, ms: number) => {
        const id = setTimeout(() => {
            timers.delete(id);
            if (!stopped) run();
        }, ms);
        timers.add(id);
    };

    const fill = (lane: Element[], score: number, before: number) => {
        lane.forEach((segment, i) => {
            segment.classList.toggle("on", i < score);
            segment.classList.toggle("new", i === score - 1 && score > before && before > 0);
        });
    };

    const draw = (bumpYou = false, bumpOpp = false, before = { you, opp }) => {
        youScore.textContent = String(you);
        oppScore.textContent = String(opp);
        fill(laneYou, you, before.you);
        fill(laneOpp, opp, before.opp);
        if (bumpYou) restart(youScore, "bump");
        if (bumpOpp) restart(oppScore, "bump");
        comboText.textContent = streak > 1 ? `${streak} in a row` : "Combo reset";
        combo.classList.toggle("off", streak < 2);
        if (floatYou) floatYou.textContent = String(you);
        if (barYou) barYou.style.width = `${(you / TARGET) * 100}%`;
        if (barOpp) barOpp.style.width = `${(opp / TARGET) * 100}%`;
    };

    const tick = () => {
        timer.textContent = clock(seconds);
        tbar.style.width = `${(seconds / DURATION) * 100}%`;
        timer.parentElement?.classList.toggle("low", seconds <= 15);
    };

    const reset = () => {
        you = START.you;
        opp = START.opp;
        seconds = START.seconds;
        streak = START.combo;
        done = false;
        draw();
        tick();
    };

    const press = (digit: string) => {
        const key = keys.find((k) => k.textContent?.trim() === digit);
        if (!key) return;
        key.classList.add("press");
        later(() => key.classList.remove("press"), 140);
    };

    const finish = () => {
        done = true;
        later(() => {
            reset();
            ask();
            later(oppTick, 2200);
        }, 2600);
    };

    const ask = () => {
        if (done) return;
        const [question, right] = QUESTIONS[asked++ % QUESTIONS.length] ?? QUESTIONS[0]!;
        expr.textContent = question;
        restart(expr, "in");
        answer.textContent = "";
        box.classList.remove("ok", "bad");
        const wrong = Math.random() < 0.14;
        const started = performance.now();
        let typed = "";
        let at = 0;

        const type = () => {
            if (done) return;
            const digit = right[at] ?? "";
            typed += digit;
            press(digit);
            answer.textContent = typed;
            at++;
            if (typed !== right) {
                later(step, 150 + Math.random() * 170);
                return;
            }
            box.classList.add("ok");
            const before = { you, opp };
            you++;
            streak++;
            last.textContent = `${question} = ${right} · ${((performance.now() - started) / 1000).toFixed(1)}s`;
            draw(true, false, before);
            combo.classList.remove("hot");
            if (streak > 1) restart(combo, "hot");
            if (you >= TARGET) return finish();
            later(ask, 380);
        };

        const step = () => {
            if (done) return;
            if (!wrong || at !== right.length - 1) return type();
            const bad = wrongDigit(right[at] ?? "0");
            press(bad);
            answer.textContent = typed + bad;
            box.classList.add("bad");
            pad.classList.add("locked");
            streak = 0;
            draw();
            hint.textContent = "Locked for 1 second";
            hint.classList.add("lock");
            later(() => {
                pad.classList.remove("locked");
                box.classList.remove("bad");
                answer.textContent = typed;
                hint.textContent = "Submits when correct";
                hint.classList.remove("lock");
                later(type, 220);
            }, 1000);
        };

        later(step, 420 + Math.random() * 300);
    };

    const oppTick = () => {
        if (done) return;
        const before = { you, opp };
        opp++;
        draw(false, true, before);
        if (opp >= TARGET) return finish();
        later(oppTick, 1900 + Math.random() * 1500);
    };

    const second = setInterval(() => {
        if (done || stopped) return;
        seconds = Math.max(0, seconds - 1);
        tick();
        if (seconds === 0) finish();
    }, 1000);

    motion.addEventListener("change", () => {
        if (!motion.matches) return;
        stopped = true;
        clearInterval(second);
        for (const id of timers) clearTimeout(id);
        timers.clear();
        keys.forEach((key) => key.classList.remove("press"));
        pad.classList.remove("locked");
        box.classList.remove("ok", "bad");
        expr.textContent = QUESTIONS[0]?.[0] ?? "";
        answer.textContent = "";
        hint.textContent = "Submits when correct";
        hint.classList.remove("lock");
        reset();
    });

    reset();
    ask();
    later(oppTick, 2000);
}
