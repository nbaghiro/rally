if (window.self !== window.top) document.documentElement.classList.add("embedded");
const CA = {};

CA.statusBars = () => {
  const icons = `<span class="ic">
    <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>
    <svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor"><path d="M8 2.4c2.3 0 4.4.9 5.9 2.4l1.1-1.1A9.9 9.9 0 0 0 8 .8 9.9 9.9 0 0 0 1 3.7l1.1 1.1A8.3 8.3 0 0 1 8 2.4zm0 3.2c1.4 0 2.7.6 3.7 1.5l1.1-1.1A6.8 6.8 0 0 0 8 4a6.8 6.8 0 0 0-4.8 2l1.1 1.1c1-.9 2.3-1.5 3.7-1.5zm0 3.2c.6 0 1.1.2 1.5.6L8 11 6.5 9.4c.4-.4.9-.6 1.5-.6z"/></svg>
    <svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="currentColor" opacity=".4"/><rect x="2" y="2" width="18" height="9" rx="2" fill="currentColor"/><path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2z" fill="currentColor" opacity=".45"/></svg></span>`;
  document.querySelectorAll(".sb").forEach(el => { if (!el.innerHTML.trim()) el.innerHTML = `<span>9:41</span>${icons}`; });
};
CA.statusBars();

CA.segs = (id, n, cls) => {
  const el = document.getElementById(id);
  if (!el) return;
  const prev = el.querySelectorAll("i.on").length;
  el.innerHTML = Array.from({ length: 20 }, (_, i) => `<i class="${i < n ? "on" : ""}${i === n - 1 && n > prev && prev > 0 ? " new" : ""}"></i>`).join("");
};

CA.runDuel = (o) => {
  const $ = id => document.getElementById(id);
  const Q = [["47 × 6", "282"], ["63 + 29", "92"], ["144 ÷ 12", "12"], ["85 − 38", "47"], ["17 × 4", "68"], ["256 + 179", "435"], ["91 − 47", "44"], ["13 × 13", "169"], ["108 ÷ 9", "12"], ["38 + 47", "85"], ["72 ÷ 8", "9"], ["8 × 27", "216"]];
  const pad = $(o.pad);
  const keys = pad ? [...pad.querySelectorAll("button")] : [];
  const keyFor = d => keys.find(k => k.textContent.trim() === d);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let you, opp, t, combo, qi = 0, done = false;
  const m = o.mirror || {};

  const draw = (bumpYou, bumpOpp) => {
    $(o.you).textContent = you; $(o.opp).textContent = opp;
    CA.segs(o.segYou, you); CA.segs(o.segOpp, opp);
    if (bumpYou) { $(o.you).classList.remove("bump"); void $(o.you).offsetWidth; $(o.you).classList.add("bump"); }
    if (bumpOpp) { $(o.opp).classList.remove("bump"); void $(o.opp).offsetWidth; $(o.opp).classList.add("bump"); }
    $(o.combo).textContent = combo > 1 ? `${combo} in a row` : "Combo reset";
    $(o.comboEl).classList.toggle("off", combo < 2);
    if (o.onDraw) o.onDraw({ you, opp, combo });
    if (m.you) {
      $(m.you).textContent = you; $(m.opp).textContent = opp;
      $(m.laneYou).style.width = (you / 20 * 100) + "%"; $(m.laneOpp).style.width = (opp / 20 * 100) + "%";
      $(m.combo).textContent = combo > 1 ? `${combo} in a row` : "None yet";
    }
  };
  const setT = () => {
    $(o.timer).textContent = fmt(t);
    if (o.tbar) $(o.tbar).style.width = (t / 90 * 100) + "%";
    if (o.ring) { const c = $(o.ring); const len = c.getTotalLength(); c.style.strokeDasharray = len; c.style.strokeDashoffset = len * (1 - t / 90); }
    if (o.onTick) o.onTick(t);
  };
  const fmt = s => `0:${String(s).padStart(2, "0")}`;
  const pop = id => { if (!id) return; const el = $(id); el.classList.remove("go"); void el.offsetWidth; el.classList.add("go"); };

  const reset = () => { you = 12; opp = 10; t = 52; combo = 3; done = false; draw(); setT(); };
  reset();
  if (reduce) return;

  const press = d => { const k = keyFor(d); if (!k) return; k.classList.add("press"); setTimeout(() => k.classList.remove("press"), 140); };
  const ansEl = $(o.ans), exprEl = $(o.expr), wrap = ansEl.parentElement;

  const ask = () => {
    if (done) return;
    const [e, a] = Q[qi++ % Q.length];
    exprEl.textContent = e; if (o.onAsk) o.onAsk(e, a); exprEl.classList.remove("in"); void exprEl.offsetWidth; exprEl.classList.add("in");
    ansEl.textContent = ""; wrap.classList.remove("ok", "bad");
    const wrong = Math.random() < .14;
    let typed = "", i = 0, start = performance.now();
    const step = () => {
      if (done) return;
      if (wrong && i === a.length - 1) {
        const bad = String((+a[i] + 3) % 10);
        press(bad); ansEl.textContent = typed + bad; wrap.classList.add("bad");
        pad && pad.classList.add("locked"); combo = 0; draw();
        const hint = wrap.parentElement.querySelector(".d-hint");
        if (hint) { hint.textContent = "Locked for 1 second"; hint.classList.add("lock"); }
        setTimeout(() => {
          pad && pad.classList.remove("locked"); wrap.classList.remove("bad"); ansEl.textContent = typed;
          if (hint) { hint.textContent = "Submits when correct"; hint.classList.remove("lock"); }
          setTimeout(step2, 220);
        }, 1000);
        return;
      }
      step2();
    };
    const step2 = () => {
      if (done) return;
      typed += a[i]; press(a[i]); ansEl.textContent = typed; i++;
      if (typed === a) {
        wrap.classList.add("ok"); you++; combo++;
        const secs = ((performance.now() - start) / 1000).toFixed(1);
        $(o.last).textContent = `${e} = ${a} · ${secs}s`;
        draw(true, false); pop(m.popYou);
        const c = $(o.comboEl); c.classList.remove("hot"); void c.offsetWidth; if (combo > 1) c.classList.add("hot");
        if (you >= 20) return finish();
        setTimeout(ask, 380);
      } else setTimeout(step, 150 + Math.random() * 170);
    };
    setTimeout(step, 420 + Math.random() * 300);
  };

  const oppTick = () => {
    if (done) return;
    opp++; draw(false, true); pop(m.popOpp);
    if (m.oppLast) $(m.oppLast).textContent = (1 + Math.random() * 1.6).toFixed(1) + "s";
    if (opp >= 20) return finish();
    setTimeout(oppTick, 1900 + Math.random() * 1500);
  };

  const clock = setInterval(() => {
    if (done) return;
    t = Math.max(0, t - 1); setT();
    $(o.timer).parentElement.classList.toggle("low", t <= 15);
    if (t === 0) finish();
  }, 1000);

  const finish = () => { done = true; setTimeout(() => { reset(); ask(); setTimeout(oppTick, 2200); }, 2600); };
  ask(); setTimeout(oppTick, 2000);
};

// odometer: each digit is a rolling column; other characters are static
CA.roll = (el, str) => {
  const prev = el.dataset.v || "";
  el.dataset.v = str;
  el.innerHTML = [...str].map((ch, i) => {
    if (!/[0-9]/.test(ch)) return `<span class="st">${ch === " " ? "&nbsp;" : ch}</span>`;
    const from = /[0-9]/.test(prev[i]) ? +prev[i] : 0;
    return `<span class="od" style="--f:${from};--t:${ch}"><span>0<br>1<br>2<br>3<br>4<br>5<br>6<br>7<br>8<br>9</span></span>`;
  }).join("");
  requestAnimationFrame(() => requestAnimationFrame(() => el.querySelectorAll(".od").forEach(d => d.classList.add("go"))));
};
